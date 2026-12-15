"use client";

import { useLocale, useTranslations } from "next-intl";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clockRange } from "@/lib/clock-format";
import { cn } from "@/lib/utils";
import type { ShiftConflict } from "@/server/services/schedule";

export interface Conflict {
  /** What the scheduler was doing when the change was found. */
  action: "save" | "delete";
  info: ShiftConflict;
}

/**
 * Someone changed (or deleted) the shift after this scheduler opened it. Shows what it is
 * now and lets them keep the other change or go ahead with theirs.
 */
export function ConflictNotice({
  conflict,
  pending,
  onForce,
  onDiscard,
  className,
}: {
  conflict: Conflict;
  pending: boolean;
  /** Go ahead anyway: save over the other change, or delete it. */
  onForce: () => void;
  /** Keep what's there now: close and show the current schedule. */
  onDiscard: () => void;
  className?: string;
}) {
  const t = useTranslations("schedule.conflict");
  const ts = useTranslations("schedule");
  const locale = useLocale();
  const { info, action } = conflict;
  const box = cn(
    "space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50",
    className,
  );

  if (info.deleted) {
    return (
      <div role="alert" className={box} data-testid="shift-conflict">
        <p className="flex items-center gap-2 font-medium">
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          {t("deleted")}
        </p>
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="outline" onClick={onDiscard}>
            {t("close")}
          </Button>
        </div>
      </div>
    );
  }

  const { now } = info;
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${now.date}T12:00:00Z`));
  const details = [`${day}, ${clockRange(now.start, now.end)}`, now.member ?? ts("openShift"), now.position, now.location].filter(Boolean).join(" · ");
  const at = new Date(info.changedAt);
  const sameDay = at.toDateString() === new Date().toDateString();
  const when = new Intl.DateTimeFormat(locale, {
    ...(sameDay ? {} : { month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(at);

  return (
    <div role="alert" className={box} data-testid="shift-conflict">
      <p className="flex items-center gap-2 font-medium">
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {t("changed", { time: when })}
      </p>
      <p>
        {t("now")} <strong className="font-medium">{details}</strong>
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onDiscard}>
          {action === "save" ? t("discard") : t("keep")}
        </Button>
        <Button type="button" size="sm" variant={action === "delete" ? "destructive" : "default"} disabled={pending} onClick={onForce}>
          {action === "save" ? t("saveAnyway") : t("deleteAnyway")}
        </Button>
      </div>
    </div>
  );
}
