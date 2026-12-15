import "server-only";
import { rawDb } from "@/server/db/client";
import { BATCHED_TYPES } from "@/server/services/notifications";
import { flushOpenShiftNotifications, OPEN_SHIFTS } from "@/server/services/open-shifts";
import { flushBusinessNotifications, SCHEDULE_CHANGED } from "@/server/services/schedule-notify";
import { sendEmail } from "@/server/email/send";
import { notificationEmail } from "@/server/email/templates";
import { env } from "@/lib/env";
import { raiseMissingClockOuts } from "@/server/services/clock";

/** §7.3: flag entries open past maxShiftHours in every business, and notify immediately. */
export async function raiseAllMissingClockOuts() {
  const open = await rawDb.timeEntry.findMany({ where: { clockOut: null, NOT: { clockIn: null } }, distinct: ["businessId"], select: { businessId: true } });
  for (const { businessId } of open) await raiseMissingClockOuts(businessId);
}

/**
 * Flushes every business's due notifications and emails them, unless the person
 * opted out of email for that type. Runs from the in-process scheduler
 * (instrumentation.ts) and from /api/cron/notifications.
 */
export async function flushAllDueNotifications(now = new Date()) {
  const due = await rawDb.notification.findMany({
    where: { flushAfter: { lte: now }, type: { in: BATCHED_TYPES } },
    distinct: ["businessId"],
    select: { businessId: true },
  });
  let sent = 0;
  for (const { businessId } of due) {
    const messages = [
      ...(await flushBusinessNotifications(businessId, now)).map((m) => ({ ...m, type: SCHEDULE_CHANGED, template: "schedule-changed", path: "schedule?view=mine" })),
      ...(await flushOpenShiftNotifications(businessId, now)).map((m) => ({ ...m, type: OPEN_SHIFTS, template: "open-shifts", path: "requests?tab=available" })),
    ];
    for (const m of messages) {
      const membership = await rawDb.membership.findFirst({
        where: { id: m.membershipId, businessId, status: "active", accessRevokedAt: null },
        include: { user: { select: { email: true } } },
      });
      if (!membership) continue;
      const pref = await rawDb.notificationPreference.findUnique({
        where: { membershipId_type: { membershipId: m.membershipId, type: m.type } },
      });
      if (pref && !pref.email) continue;
      const tpl = await notificationEmail({ title: m.title, body: m.body, url: `${env().APP_URL}/b/${businessId}/${m.path}` });
      await sendEmail({ to: membership.user.email, template: m.template, businessId, ...tpl });
      await rawDb.notification.update({ where: { id: m.notificationId }, data: { emailedAt: new Date() } });
      sent++;
    }
  }
  // Non-batched notifications (requests, announcements…): one email each, unless opted out.
  const single = await rawDb.notification.findMany({
    where: { flushAfter: { lte: now }, type: { notIn: BATCHED_TYPES }, emailedAt: null },
    take: 500,
    orderBy: { createdAt: "asc" },
  });
  for (const n of single) {
    await rawDb.notification.update({ where: { id: n.id }, data: { flushAfter: null } });
    const membership = await rawDb.membership.findFirst({
      where: { id: n.membershipId, businessId: n.businessId, status: "active", accessRevokedAt: null },
      include: { user: { select: { email: true } } },
    });
    if (!membership) continue;
    const pref = await rawDb.notificationPreference.findUnique({ where: { membershipId_type: { membershipId: n.membershipId, type: n.type } } });
    if (pref && !pref.email) continue;
    const tpl = await notificationEmail({ title: n.title, body: n.body, url: `${env().APP_URL}/b/${n.businessId}` });
    await sendEmail({ to: membership.user.email, template: n.type, businessId: n.businessId, ...tpl });
    await rawDb.notification.update({ where: { id: n.id }, data: { emailedAt: new Date() } });
    sent++;
  }
  return { businesses: due.length, sent };
}
