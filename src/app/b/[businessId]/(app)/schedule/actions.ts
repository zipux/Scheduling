"use server";

import { z } from "zod";
import { businessAction } from "@/server/action";
import type { BusinessContext } from "@/server/auth/context";
import {
  clearWeek,
  copyWeek,
  copyWeekSchema,
  createShift,
  createShifts,
  createShiftsSchema,
  createTemplate,
  deleteShift,
  deleteTemplate,
  moveShift,
  previewWarnings,
  publishWeek,
  shiftCandidates,
  shiftConflict,
  shiftInputSchema,
  templateSchema,
  undoScheduleChange,
  undoScheduleSchema,
  updateShift,
  weekScopeSchema,
} from "@/server/services/schedule";
import { saveLocationPreference } from "@/server/services/location-scope";
import { rotateCalendarFeed } from "@/server/platform/calendar";

/** `seen`: the shift's version when the scheduler opened it. A change since is returned, not saved over. */
const seenVersion = z.string().min(1).optional();
const checked = async <T>(ctx: BusinessContext, id: string, version: string | undefined, then: () => Promise<T>) => {
  const conflict = version ? await shiftConflict(ctx, id, version) : null;
  return conflict ? { conflict } : { conflict: null, ...(await then()) };
};

export const createShiftAction = businessAction(shiftInputSchema, createShift);
export const updateShiftAction = businessAction(
  shiftInputSchema.extend({ id: z.string().min(1), unchangedSince: z.string().optional(), seen: seenVersion }),
  (ctx, { id, unchangedSince, seen, ...input }) => checked(ctx, id, seen, () => updateShift(ctx, id, input, unchangedSince)),
);
export const shiftCandidatesAction = businessAction(shiftInputSchema.extend({ id: z.string().nullable().optional() }), shiftCandidates);
export const previewWarningsAction = businessAction(shiftInputSchema.extend({ id: z.string().nullable().optional() }), previewWarnings);
export const deleteShiftAction = businessAction(z.object({ id: z.string().min(1), seen: seenVersion }), (ctx, i) =>
  checked(ctx, i.id, i.seen, async () => (await deleteShift(ctx, i.id), {})),
);
export const moveShiftAction = businessAction(
  z.object({ id: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), membershipId: z.string().min(1).nullable(), seen: seenVersion }),
  (ctx, i) => checked(ctx, i.id, i.seen, () => moveShift(ctx, i.id, { date: i.date, membershipId: i.membershipId })),
);
export const publishWeekAction = businessAction(weekScopeSchema, publishWeek);
export const createShiftsAction = businessAction(createShiftsSchema, createShifts);
export const copyWeekAction = businessAction(copyWeekSchema, copyWeek);
export const clearWeekAction = businessAction(weekScopeSchema, clearWeek);
export const undoScheduleAction = businessAction(undoScheduleSchema, undoScheduleChange);
export const createTemplateAction = businessAction(templateSchema, async (ctx, i) => ({ id: (await createTemplate(ctx, i)).id }));
export const deleteTemplateAction = businessAction(z.object({ id: z.string().min(1) }), (ctx, i) => deleteTemplate(ctx, i.id));
export const saveLocationPreferenceAction = businessAction(z.object({ value: z.string().min(1) }), (ctx, i) =>
  saveLocationPreference(ctx, i.value),
);
export const rotateCalendarFeedAction = businessAction(z.object({}), (ctx) => rotateCalendarFeed(ctx.userId));
