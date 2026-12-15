"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { TriangleAlert } from "lucide-react";
import { warningText } from "@/components/app/warning-text";
import type { ScheduleWarning } from "@/lib/schedule-warnings";
import { cn } from "@/lib/utils";
import { shiftCandidatesAction } from "./actions";
import { fmtHours } from "./planning";
import type { BoardData } from "./types";

type Draft = { date: string; start: string; end: string; breakMinutes: number; locationId: string; positionId: string | null };
export interface Found {
  shiftHours: number;
  people: { id: string; hours: number; warnings: ScheduleWarning[] }[];
}

/** Who could work the hours being typed. Null while it's being worked out. */
export function useCandidates(businessId: string, draft: Draft, shiftId: string | undefined, enabled: boolean): Found | null {
  const { date, start, end, breakMinutes, locationId, positionId } = draft;
  const key = JSON.stringify([date, start, end, breakMinutes, locationId, positionId]);
  const [found, setFound] = useState<(Found & { key: string }) | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const timer = setTimeout(async () => {
      const res = await shiftCandidatesAction(businessId, { date, start, end, breakMinutes, locationId, positionId, membershipId: null, id: shiftId ?? null });
      if (live) setFound({ key, ...(res.ok ? res.data : { shiftHours: 0, people: [] }) });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [businessId, date, start, end, breakMinutes, locationId, positionId, shiftId, enabled, key]);
  return found?.key === key ? found : null;
}

/** People who could take the shift: nothing in the way first, then fewest hours. */
export function WhoCanWork({
  data,
  found,
  ready,
  hasPosition,
  onPick,
  className,
}: {
  data: BoardData;
  found: Found | null;
  /** Times and location are filled in. */
  ready: boolean;
  hasPosition: boolean;
  onPick: (membershipId: string) => void;
  className?: string;
}) {
  const t = useTranslations("schedule.who");
  const tw = useTranslations("warnings");
  // Only people who can be chosen in this view.
  const people = (found?.people ?? []).flatMap((p) => {
    const member = data.members.find((m) => m.id === p.id);
    return member ? [{ ...p, name: member.name }] : [];
  });
  return (
    <section className={cn("rounded-lg bg-muted/40 p-3 text-sm", className)} aria-label={t("title")} data-testid="who-can-work">
      <h3 className="font-medium">{t("title")}</h3>
      <p className="mb-2 text-xs text-muted-foreground">{!ready ? t("needTimes") : hasPosition ? t("hint") : t("hintNoPosition")}</p>
      {ready && !found && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("checking")}
        </p>
      )}
      {ready && found && people.length === 0 && <p className="text-xs">{t("none")}</p>}
      {ready && people.length > 0 && (
        <ul className="space-y-1">
          {people.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p.id)} className="min-h-11 w-full rounded-md border bg-background px-2.5 py-1.5 text-left hover:bg-muted">
                <span className="block truncate font-medium">{p.name}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">{t("hours", { before: fmtHours(p.hours), after: fmtHours(p.hours + found!.shiftHours) })}</span>
                {p.warnings.map((w, i) => (
                  <span key={i} className="mt-0.5 flex gap-1 text-xs text-amber-800 dark:text-amber-300">
                    <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                    {warningText(tw, w)}
                  </span>
                ))}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
