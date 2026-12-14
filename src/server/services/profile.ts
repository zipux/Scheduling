import "server-only";
import { z } from "zod";
import { pinDigest } from "@/lib/crypto";
import { env } from "@/lib/env";
import { audit } from "@/server/audit";
import { UserError } from "@/server/action";
import type { BusinessContext } from "@/server/auth/context";
import { sessionIsFresh, verifyUserPassword } from "@/server/auth/reauth";
import { canManagePerson } from "@/lib/permissions";

/** "+1 (416) 555-0100" → "+14165550100". Requires a country code. */
export function normalizePhone(v: string): string {
  return v.replace(/[\s().-]/g, "");
}
const phone = z
  .string()
  .trim()
  .transform(normalizePhone)
  .refine((v) => /^\+[1-9]\d{6,14}$/.test(v), "Include the country code, e.g. +1 416 555 0100");

export const pinSchema = z
  .object({
    pin: z.string().regex(/^\d{4,6}$/, "Use 4 to 6 digits"),
    pinConfirm: z.string(),
  })
  .refine((v) => v.pin === v.pinConfirm, { path: ["pinConfirm"], message: "PINs don't match" });

function pastDate(v: string) {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d < new Date() && d.getUTCFullYear() >= 1900;
}

/** What can be changed after onboarding. Date of birth can't: age rules depend on it. */
const contactFields = z.object({
  phone,
  address: z.string().trim().min(5, "Enter the full address").max(300),
  emergencyContactName: z.string().trim().min(1, "Enter a name").max(120),
  emergencyContactRelation: z.string().trim().min(1, "Enter the relationship").max(60),
  emergencyContactPhone: phone,
});
/** Only the fields being changed are sent. */
export const contactSchema = contactFields.partial();
export const memberContactSchema = contactSchema.extend({ membershipId: z.string().min(1) });

export const profileSchema = contactFields
  .extend({
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter your date of birth").refine(pastDate, "Enter a real date of birth"),
    pin: z.string().regex(/^\d{4,6}$/, "Use 4 to 6 digits"),
    pinConfirm: z.string(),
  })
  .refine((v) => v.pin === v.pinConfirm, { path: ["pinConfirm"], message: "PINs don't match" });

export async function hashPin(membershipId: string, pin: string) {
  return pinDigest(env().PIN_HMAC_SECRET, membershipId, pin);
}

export async function completeProfile(ctx: BusinessContext, input: z.infer<typeof profileSchema>) {
  const data = {
    phone: input.phone,
    dateOfBirth: new Date(`${input.dateOfBirth}T00:00:00Z`),
    address: input.address,
    emergencyContactName: input.emergencyContactName,
    emergencyContactRelation: input.emergencyContactRelation,
    emergencyContactPhone: input.emergencyContactPhone,
    pinHmac: await hashPin(ctx.membership.id, input.pin),
    pinFailedAttempts: 0,
    pinLockedUntil: null,
    completedAt: new Date(),
  };
  await ctx.db.employeeProfile.upsert({
    where: { membershipId: ctx.membership.id },
    create: { membershipId: ctx.membership.id, ...data } as never,
    update: data,
  });
}

/** The editable details as form values. */
export function contactValues(p: Partial<Record<keyof z.infer<typeof contactFields>, string | null>>) {
  return {
    phone: p.phone ?? "",
    address: p.address ?? "",
    emergencyContactName: p.emergencyContactName ?? "",
    emergencyContactRelation: p.emergencyContactRelation ?? "",
    emergencyContactPhone: p.emergencyContactPhone ?? "",
  };
}

async function saveContact(ctx: BusinessContext, membershipId: string, input: z.infer<typeof contactSchema>) {
  const profile = await ctx.db.employeeProfile.findUnique({ where: { membershipId } });
  // Until then the details come from the person's own onboarding form.
  if (!profile?.completedAt) throw new UserError("They haven't completed their profile yet.");
  const changes = Object.fromEntries(
    contactFields
      .keyof()
      .options.filter((f) => input[f] !== undefined && input[f] !== profile[f])
      .map((f) => [f, input[f]]),
  );
  if (!Object.keys(changes).length) return;
  await ctx.db.employeeProfile.update({ where: { membershipId }, data: changes });
  // Which details changed, not what they are: the log must not become a second copy of private data.
  await audit({
    businessId: ctx.businessId,
    actorUserId: ctx.userId,
    action: "PROFILE_UPDATED",
    targetType: "Membership",
    targetId: membershipId,
    data: { changed: Object.keys(changes) },
  });
}

/** §10 Account: everyone keeps their own contact details up to date. */
export async function updateOwnContact(ctx: BusinessContext, input: z.infer<typeof contactSchema>) {
  await saveContact(ctx, ctx.membership.id, input);
}

/** From a person's page (§3.1 `employees.edit`): someone junior to you, or yourself, as on Account. */
export async function updateMemberContact(ctx: BusinessContext, { membershipId, ...input }: z.infer<typeof memberContactSchema>) {
  const target = await ctx.db.membership.findUnique({ where: { id: membershipId }, include: { role: true } });
  if (!target) throw new UserError("Person not found.");
  const self = target.id === ctx.membership.id;
  if (!self && !canManagePerson(ctx.actor, { membershipId: target.id, rank: target.role.rank }, "employees.edit")) {
    throw new UserError("You can only change details for people junior to you.");
  }
  await saveContact(ctx, membershipId, input);
}

/** First PIN after a manager reset — only allowed when no PIN is set. */
export async function setInitialPin(ctx: BusinessContext, input: z.infer<typeof pinSchema>) {
  const profile = await ctx.db.employeeProfile.findUnique({ where: { membershipId: ctx.membership.id } });
  if (profile?.pinHmac) throw new UserError("You already have a PIN. Change it from your account page.");
  await ctx.db.employeeProfile.update({
    where: { membershipId: ctx.membership.id },
    data: { pinHmac: await hashPin(ctx.membership.id, input.pin), pinFailedAttempts: 0, pinLockedUntil: null },
  });
}

export const changePinSchema = z
  .object({ currentPassword: z.string().max(200).optional(), pin: z.string().regex(/^\d{4,6}$/, "Use 4 to 6 digits"), pinConfirm: z.string() })
  .refine((v) => v.pin === v.pinConfirm, { path: ["pinConfirm"], message: "PINs don't match" });

/** §7.1: changing your PIN requires your password, or a fresh magic-link sign-in. */
export async function changePin(ctx: BusinessContext, input: z.infer<typeof changePinSchema>) {
  const ok = input.currentPassword
    ? await verifyUserPassword(ctx.userId, input.currentPassword)
    : await sessionIsFresh();
  if (!ok) {
    throw new UserError(
      input.currentPassword
        ? "That password isn't right."
        : "Confirm it's you: enter your password, or sign in again with an email link.",
      input.currentPassword ? { currentPassword: ["Incorrect password"] } : undefined,
    );
  }
  await ctx.db.employeeProfile.update({
    where: { membershipId: ctx.membership.id },
    data: { pinHmac: await hashPin(ctx.membership.id, input.pin), pinFailedAttempts: 0, pinLockedUntil: null },
  });
  await audit({ businessId: ctx.businessId, actorUserId: ctx.userId, action: "PIN_CHANGED", targetType: "Membership", targetId: ctx.membership.id });
}

/** Managers reset (clear) a PIN; the employee sets a new one on next visit. */
export async function resetPin(ctx: BusinessContext, membershipId: string) {
  const target = await ctx.db.membership.findUnique({ where: { id: membershipId }, include: { role: true } });
  if (!target) throw new UserError("Person not found.");
  if (!canManagePerson(ctx.actor, { membershipId: target.id, rank: target.role.rank }, "employees.edit")) {
    throw new UserError("You can only reset PINs for people junior to you.");
  }
  await ctx.db.employeeProfile.update({
    where: { membershipId },
    data: { pinHmac: null, pinFailedAttempts: 0, pinLockedUntil: null },
  });
  await audit({ businessId: ctx.businessId, actorUserId: ctx.userId, action: "PIN_RESET", targetType: "Membership", targetId: membershipId });
}
