import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { fmtHours, overtimeStatus, weekHours, type DayStatus } from "./planning";
import type { BoardData } from "./types";

/** Row id of the open shifts, in both the Week and the Day view. */
export const OPEN = "__open__";

export const HATCH_GREY = "bg-[repeating-linear-gradient(135deg,var(--color-zinc-200)_0_3px,transparent_3px_9px)] dark:bg-[repeating-linear-gradient(135deg,var(--color-zinc-800)_0_3px,transparent_3px_9px)]";
export const HATCH_AMBER = "bg-[repeating-linear-gradient(135deg,var(--color-amber-200)_0_3px,transparent_3px_9px)] dark:bg-[repeating-linear-gradient(135deg,var(--color-amber-900)_0_3px,transparent_3px_9px)]";

/** Cell background for a person's availability that day. */
export function statusClass(st: DayStatus) {
  return st.kind === "between" ? "bg-emerald-50 dark:bg-emerald-950/40" : st.kind === "unavailable" ? HATCH_GREY : st.kind === "timeOff" ? HATCH_AMBER : "";
}

export function dayLabel(date: string, style: "short" | "long" = "short") {
  const d = new Date(`${date}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-CA", {
    weekday: "short",
    day: "numeric",
    month: style === "long" ? "long" : "short",
    timeZone: "UTC",
  }).format(d);
}

/** Planned hours this week under a name, flagged when overtime is close. Managers only. */
export function WeekHours({ data, memberId }: { data: BoardData; memberId: string }) {
  const t = useTranslations("schedule");
  if (!data.planning) return null;
  const total = weekHours(data, memberId);
  const hours = fmtHours(total);
  const st = overtimeStatus(total, data.planning.weeklyThresholdHours);
  return (
    <span className={cn("mt-0.5 block text-xs tabular-nums print:hidden", st.kind === "ok" ? "text-muted-foreground" : "font-medium text-amber-800 dark:text-amber-300")} data-testid="week-hours">
      {st.kind === "over" ? t("weekHoursOver", { hours, over: fmtHours(st.by) }) : st.kind === "close" ? t("weekHoursClose", { hours, left: fmtHours(st.by) }) : t("weekHours", { hours })}
    </span>
  );
}
