"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { undoScheduleAction, updateShiftAction } from "./actions";
import type { BoardShift } from "./types";

export interface Undo {
  /** Deleted shifts to bring back. */
  restoreIds?: string[];
  /** Draft shifts to remove again. */
  removeIds?: string[];
  /** An edited or moved shift as it was, and its version after the change. */
  revert?: { shift: BoardShift; updatedAt: string };
}

const inputOf = (s: BoardShift) => ({
  id: s.id,
  date: s.date,
  start: s.start,
  end: s.end,
  breakMinutes: s.breakMinutes,
  locationId: s.locationId,
  positionId: s.positionId,
  membershipId: s.membershipId,
  notes: s.notes,
  geofenceOverride: s.geofenceOverride,
});

/** A toast with Undo. Whole-week changes stay on screen longer than single ones. */
export function useUndoToast(businessId: string) {
  const t = useTranslations("schedule.bulk");
  const router = useRouter();
  return (message: string, undo: Undo, duration = 10_000) => {
    const { restoreIds = [], removeIds = [], revert } = undo;
    const apply = async () => {
      if (revert) {
        const res = await updateShiftAction(businessId, { ...inputOf(revert.shift), unchangedSince: revert.updatedAt });
        if (!res.ok) return res;
      }
      return restoreIds.length || removeIds.length ? undoScheduleAction(businessId, { restoreIds, removeIds }) : { ok: true as const };
    };
    toast.success(message, {
      duration,
      action: {
        label: t("undo"),
        onClick: async () => {
          const res = await apply();
          if (res.ok) toast.success(t("undone"));
          else toast.error(res.error);
          router.refresh();
        },
      },
    });
  };
}
