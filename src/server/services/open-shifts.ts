import "server-only";
import type { BusinessContext } from "@/server/auth/context";
import { tenantDb } from "@/server/db/tenant";
import { isEligibleFor } from "@/lib/eligibility";
import { describeOpenShift } from "@/lib/shift-diff";
import { loadCandidates } from "./requests/common";
import { NOTIFY_DEBOUNCE_MINUTES, viewOf, weekOfShift } from "./schedule-notify";

/**
 * Telling staff about open shifts they could take.
 *
 * Whoever could claim the shift (§6.0, the same rule as Requests → Available shifts)
 * gets one message per week of the schedule, after the usual quiet period. What's still
 * open is checked again when the message is sent, so a shift that was filled, changed
 * back or deleted in the meantime is never announced.
 */
export const OPEN_SHIFTS = "shifts.open";
const LISTED = 5;

interface OpenPayload {
  weekStart: string;
  shiftIds: string[];
}

type OpenShift = {
  id: string;
  status: string;
  membershipId: string | null;
  positionId: string | null;
  locationId: string;
  startsAt: Date;
  endsAt: Date;
  location: { timezone: string };
};

const spanOf = (shifts: { startsAt: Date; endsAt: Date }[]) => ({
  startsAt: new Date(Math.min(...shifts.map((s) => s.startsAt.getTime()))),
  endsAt: new Date(Math.max(...shifts.map((s) => s.endsAt.getTime()))),
});

/**
 * Call AFTER shifts became open and visible to staff. `exclude` leaves out people who
 * don't need telling: whoever made the change, and whoever just gave the shift up.
 */
export async function enqueueOpenShifts(ctx: BusinessContext, shifts: OpenShift[], exclude: (string | null)[] = []) {
  const now = new Date();
  const open = shifts.filter((s) => s.status === "published" && !s.membershipId && s.startsAt > now);
  if (!open.length) return;
  const skip = new Set([ctx.membership.id, ...exclude]);
  const [people, positions] = await Promise.all([
    loadCandidates(ctx.db, { status: "active", accessRevokedAt: null }, spanOf(open)),
    ctx.db.position.findMany({ select: { id: true, requiresMinimumAge: true } }),
  ]);
  const minAge = new Map(positions.map((p) => [p.id, p.requiresMinimumAge]));
  const wanted = new Map<string, { membershipId: string; payload: OpenPayload }>();
  for (const p of people) {
    if (skip.has(p.membershipId)) continue;
    for (const s of open) {
      const tz = s.location.timezone;
      if (!isEligibleFor(p, { ...s, tz, requiresMinimumAge: s.positionId ? (minAge.get(s.positionId) ?? null) : null }).eligible) continue;
      const weekStart = weekOfShift(s, tz);
      const key = `open:${p.membershipId}:${weekStart}`;
      const entry = wanted.get(key) ?? { membershipId: p.membershipId, payload: { weekStart, shiftIds: [] } };
      entry.payload.shiftIds.push(s.id);
      wanted.set(key, entry);
    }
  }
  if (!wanted.size) return;

  const flushAfter = new Date(now.getTime() + NOTIFY_DEBOUNCE_MINUTES * 60_000);
  const pending = await ctx.db.notification.findMany({ where: { batchKey: { in: [...wanted.keys()] }, flushAfter: { not: null } } });
  for (const n of pending) {
    const entry = wanted.get(n.batchKey!);
    if (!entry) continue;
    const before = n.payload as unknown as OpenPayload;
    const payload: OpenPayload = { ...before, shiftIds: [...new Set([...before.shiftIds, ...entry.payload.shiftIds])] };
    await ctx.db.notification.update({ where: { id: n.id }, data: { payload: payload as never, flushAfter } });
    wanted.delete(n.batchKey!);
  }
  if (wanted.size) {
    await ctx.db.notification.createMany({
      data: [...wanted].map(([batchKey, { membershipId, payload }]) => ({ membershipId, type: OPEN_SHIFTS, title: "", body: "", batchKey, flushAfter, payload })) as never,
    });
  }
}

/** Sends one business's due open-shift messages. Returns them so the caller can email them. */
export async function flushOpenShiftNotifications(businessId: string, now = new Date()) {
  const db = tenantDb(businessId);
  const due = await db.notification.findMany({ where: { type: OPEN_SHIFTS, flushAfter: { lte: now } } });
  const out: { notificationId: string; membershipId: string; title: string; body: string }[] = [];
  if (!due.length) return out;
  const ids = [...new Set(due.flatMap((n) => (n.payload as unknown as OpenPayload).shiftIds))];
  const [rows, claims] = await Promise.all([
    db.shift.findMany({
      where: { id: { in: ids }, deletedAt: null, status: "published", membershipId: null, startsAt: { gt: now } },
      include: { location: { select: { name: true, timezone: true } }, position: { select: { name: true, requiresMinimumAge: true } } },
      orderBy: { startsAt: "asc" },
    }),
    db.shiftTradeRequest.findMany({ where: { shiftId: { in: ids }, type: "pickup", status: "pending" } }),
  ]);
  // Someone already asked for it: the next person would only be told it's taken.
  const open = rows.filter((s) => !claims.some((c) => c.shiftId === s.id && c.claimGeneration === s.claimGeneration));
  const people = open.length ? await loadCandidates(db, { id: { in: [...new Set(due.map((n) => n.membershipId))] } }, spanOf(open)) : [];
  for (const n of due) {
    const wanted = new Set((n.payload as unknown as OpenPayload).shiftIds);
    const person = people.find((p) => p.membershipId === n.membershipId);
    const mine = person ? open.filter((s) => wanted.has(s.id) && isEligibleFor(person, { ...s, tz: s.location.timezone, requiresMinimumAge: s.position?.requiresMinimumAge ?? null }).eligible) : [];
    if (!mine.length) {
      await db.notification.delete({ where: { id: n.id } });
      continue;
    }
    const lines = mine.slice(0, LISTED).map((s) => describeOpenShift(viewOf(s)));
    const more = mine.length > LISTED ? `; and ${mine.length - LISTED} more` : "";
    const title = mine.length === 1 ? "Open shift you can take" : `${mine.length} open shifts you can take`;
    const body = `${lines.join("; ")}${more}. Claim under Requests → Available shifts.`;
    await db.notification.update({ where: { id: n.id }, data: { title, body, flushAfter: null } });
    out.push({ notificationId: n.id, membershipId: n.membershipId, title, body });
  }
  return out;
}
