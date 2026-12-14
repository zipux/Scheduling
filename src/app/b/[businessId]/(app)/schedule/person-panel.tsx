"use client";

import { useLocale, useTranslations } from "next-intl";
import { clockRange, shortClock } from "@/lib/clock-format";
import { span } from "@/lib/shift-suggestions";
import { cn } from "@/lib/utils";
import { dayStatus, fmtHours, paidOf, weekHours } from "./planning";
import type { BoardData } from "./types";

const pct = (m: number) => `${(Math.min(Math.max(m, 0), 1440) / 1440) * 100}%`;

/** The full-details side panel: the person's day, their week, and last week. */
export function PersonPanel({
  data,
  memberId,
  date,
  draft,
  excludeId,
}: {
  data: BoardData;
  memberId: string;
  date: string;
  draft: { start: string; end: string; breakMinutes: number };
  excludeId?: string;
}) {
  const t = useTranslations("schedule.quick");
  const locale = useLocale();
  const member = data.members.find((m) => m.id === memberId);
  if (!member || !data.planning) return null;
  const weekday = (d: string, style: "long" | "short" = "short") =>
    new Intl.DateTimeFormat(locale, { weekday: style, timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
  const status = dayStatus(data, memberId, date);
  const avail = data.planning.availability[memberId]?.[date];
  const valid = /^\d{2}:\d{2}$/.test(draft.start) && /^\d{2}:\d{2}$/.test(draft.end) && draft.start !== draft.end;
  const [a, b] = valid ? span(draft) : [0, 0];
  const hours = valid ? paidOf(draft) : 0;
  const total = weekHours(data, memberId, excludeId) + hours;
  const threshold = data.planning.weeklyThresholdHours;
  const day = data.days.indexOf(date);
  const lastWeek = data.planning.lastWeek.filter((s) => s.membershipId === memberId && s.day === day);
  const posName = (id: string | null) => data.positions.find((p) => p.id === id)?.name ?? "";

  return (
    <aside className="space-y-4 rounded-lg bg-muted/40 p-3 text-sm" data-testid="person-panel" aria-label={member.name}>
      <section>
        <h3 className="mb-1 text-xs font-medium text-muted-foreground">{t("panelDay", { day: weekday(date, "long") })}</h3>
        <div className="relative h-6 overflow-hidden rounded bg-background ring-1 ring-border" aria-hidden>
          {status.kind === "free" && <div className="absolute inset-0 bg-emerald-100 dark:bg-emerald-950" />}
          {avail?.kind === "between" && <div className="absolute inset-y-0 bg-emerald-200 dark:bg-emerald-900" style={{ left: pct(avail.from), width: pct(avail.to - avail.from) }} />}
          {(status.kind === "unavailable" || status.kind === "timeOff") && (
            <div className={cn("absolute inset-0", status.kind === "timeOff" ? "bg-amber-100 dark:bg-amber-950" : "bg-zinc-200 dark:bg-zinc-800")} />
          )}
          {valid && <div className="absolute inset-y-1 rounded-sm border-2 border-primary bg-primary/20" style={{ left: pct(a), width: pct(Math.min(b, 1440) - a) }} />}
        </div>
        <div className="mt-0.5 flex justify-between text-[10px] text-muted-foreground tabular-nums" aria-hidden>
          {["00:00", "06:00", "12:00", "18:00", "24:00"].map((h) => (
            <span key={h}>{shortClock(h)}</span>
          ))}
        </div>
        <p className="mt-1 text-xs">
          {status.kind === "free"
            ? t("freeAllDay")
            : status.kind === "between"
              ? t("freeBetween", { from: shortClock(status.from), to: shortClock(status.to) })
              : status.kind === "unavailable"
                ? t("unavailable")
                : t("timeOff")}
        </p>
      </section>

      <section>
        <h3 className="mb-1 text-xs font-medium text-muted-foreground">{t("panelWeek")}</h3>
        <ul className="space-y-0.5 text-xs">
          {data.days.map((d) => {
            const mine = data.shifts.filter((s) => s.membershipId === memberId && s.date === d && s.id !== excludeId);
            const editing = d === date && valid;
            const st = dayStatus(data, memberId, d);
            return (
              <li key={d} className={cn("flex gap-2", d === date && "font-medium")}>
                <span className="w-9 shrink-0 text-muted-foreground">{weekday(d)}</span>
                <span className="min-w-0 truncate tabular-nums">
                  {[...mine.map((s) => clockRange(s.start, s.end)), ...(editing ? [`${clockRange(draft.start, draft.end)} ✎`] : [])].join(", ") ||
                    (st.kind === "timeOff" ? t("timeOff") : st.kind === "unavailable" ? t("unavailable") : "—")}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs" data-testid="panel-hours">
          {threshold ? t("hoursOf", { hours: fmtHours(total), threshold: fmtHours(threshold) }) : t("hoursTotal", { hours: fmtHours(total) })}
        </p>
        {threshold ? (
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-background ring-1 ring-border" aria-hidden>
            <div className={cn("h-full", total > threshold ? "bg-amber-500" : "bg-primary")} style={{ width: `${Math.min(100, (total / threshold) * 100)}%` }} />
          </div>
        ) : null}
      </section>

      <section>
        <h3 className="mb-1 text-xs font-medium text-muted-foreground">{t("panelLastWeek", { day: weekday(date, "long") })}</h3>
        <p className="text-xs tabular-nums">
          {lastWeek.length ? lastWeek.map((s) => `${clockRange(s.start, s.end)}${s.positionId ? ` · ${posName(s.positionId)}` : ""}`).join(", ") : t("notWorking")}
        </p>
      </section>
    </aside>
  );
}
