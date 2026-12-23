"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { warningText } from "@/components/app/warning-text";
import { clockRange, shortClock } from "@/lib/clock-format";
import { fewestOn, hourRange, placeDay, stack, type Placed, type TimelineShift } from "@/lib/day-timeline";
import { formatCents } from "@/lib/money";
import { toMinutes } from "@/lib/shift-suggestions";
import { cn } from "@/lib/utils";
import { dayLabel, HATCH_AMBER, HATCH_GREY, OPEN, WeekHours } from "./board-parts";
import { dayStatus, type DayStatus } from "./planning";
import type { BoardData, BoardMember, BoardShift } from "./types";

/** Height of one line of bars: a full touch target plus its margins. */
const LINE = 52;

export interface DayGroup {
  /** null = people (or shifts) with no position. */
  position: BoardData["positions"][number] | null;
  members: BoardMember[];
}

/**
 * Everyone under their main position, in the same order every day of the week, so a
 * name is always in the same place whether or not that person works.
 */
export function groupByPosition(data: BoardData, members: BoardMember[], shown: (s: BoardShift) => boolean, picked: string[]): DayGroup[] {
  const known = new Set(data.positions.map((p) => p.id));
  const main = (m: BoardMember) => m.positionIds.find((id) => picked.includes(id)) ?? m.positionIds.find((id) => known.has(id)) ?? null;
  const worked = new Set(data.shifts.filter(shown).map((s) => (s.positionId && known.has(s.positionId) ? s.positionId : null)));
  return [...data.positions, null]
    .map((position) => ({ position, members: members.filter((m) => main(m) === (position?.id ?? null)) }))
    .filter((g) => g.members.length > 0 || worked.has(g.position?.id ?? null));
}

/** One day by the hour: how many people are on in each position, then everyone's shifts as bars. */
export function DayView({
  data,
  day,
  groups,
  shown,
  showLocation,
  dragOver,
  onDay,
  onOpenShift,
  onAdd,
  dropProps,
}: {
  data: BoardData;
  day: string;
  groups: DayGroup[];
  shown: (s: BoardShift) => boolean;
  showLocation: boolean;
  dragOver: string | null;
  onDay: (day: string) => void;
  onOpenShift: (s: BoardShift) => void;
  onAdd: (memberId: string) => void;
  /** Makes a row accept a shift dragged onto it. */
  dropProps: (date: string, rowId: string) => React.HTMLAttributes<HTMLElement>;
}) {
  const t = useTranslations("schedule");
  const tw = useTranslations("warnings");
  const shifts = data.shifts.filter(shown);
  // From every shift of the week, so the hours don't jump when a day or position is picked.
  const [first, last] = hourRange([...data.shifts, ...(data.planning?.elsewhere ?? [])]);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const x = (minutes: number) => ((Math.min(Math.max(minutes, first * 60), last * 60) - first * 60) / ((last - first) * 60)) * 100;
  const hourLabel = (h: number) => shortClock(`${h % 24}:00`);

  const index = data.days.indexOf(day);
  const known = new Set(data.positions.map((p) => p.id));
  const positionOf = (s: TimelineShift) => (s.positionId && known.has(s.positionId) ? s.positionId : null);
  const own = placeDay(shifts, day, index > 0 ? shifts.filter((s) => s.date === data.days[index - 1]) : [], first);
  // Before Monday, only schedulers have the week before to look at.
  const sunday =
    index === 0 && data.planning
      ? placeDay<TimelineShift>(
          [],
          day,
          data.planning.lastWeek.filter((s) => s.day === 6 && (groups.some((g) => g.position?.id === s.positionId) || !s.positionId)).map((s) => ({ ...s, date: "" })),
          first,
        )
      : [];
  const counted: Placed<TimelineShift>[] = [...own, ...sunday].map((p) => ({ ...p, shift: { ...p.shift, positionId: positionOf(p.shift) } }));
  // Not counted, but shown in grey, so nobody looks free who isn't: work at a location
  // that isn't on screen, or in a position that's filtered out.
  const aside = placeDay<TimelineShift>([...data.shifts.filter((s) => s.membershipId && !shown(s)), ...(data.planning?.elsewhere ?? []).map((s) => ({ ...s, positionId: null }))], day, [], first);
  const working = (d: string) => new Set(shifts.filter((s) => s.date === d && s.membershipId).map((s) => s.membershipId)).size;
  const holidays = data.holidays.filter((h) => h.date === day);
  const lines = { backgroundImage: `repeating-linear-gradient(90deg, var(--border) 0 1px, transparent 1px ${100 / hours.length}%)` };

  function bar(p: Placed<TimelineShift>, line: number, key: string, s?: BoardShift, anchor?: string) {
    const color = data.positions.find((q) => q.id === p.shift.positionId)?.color ?? "#64748b";
    const open = !p.shift.membershipId;
    const style: React.CSSProperties = {
      left: `${x(p.from)}%`,
      width: `${x(p.to) - x(p.from)}%`,
      top: line * LINE + 4,
      height: LINE - 8,
      borderColor: color,
      background: open ? "var(--background)" : `color-mix(in srgb, ${color} 20%, var(--background))`,
    };
    const cls = cn(
      "absolute z-1 min-w-11 overflow-hidden rounded-md border border-l-4 px-2 text-left text-xs whitespace-nowrap",
      (open || s?.status === "draft") && "border-dashed",
      s && s.warnings.length > 0 && "ring-2 ring-amber-400 print:ring-0",
    );
    const position = data.positions.find((q) => q.id === p.shift.positionId)?.name ?? s?.positionName ?? null;
    const text = [clockRange(p.shift.start, p.shift.end), position, showLocation && s ? s.locationName : null].filter(Boolean).join(" · ");
    const warnings = s?.warnings.map((w) => warningText(tw, w)) ?? [];
    const body = (
      <span className="flex items-center gap-1.5">
        {warnings.length > 0 && <TriangleAlert className="size-3.5 shrink-0 text-amber-700 print:hidden dark:text-amber-400" aria-label={t("hasWarnings")} />}
        <span className="truncate font-medium tabular-nums">{text}</span>
        {s?.status === "draft" && <span className="shrink-0">({t("draft")})</span>}
        {p.carried && <span className="shrink-0">{t("dayView.fromDayBefore")}</span>}
      </span>
    );
    const title = [text, ...warnings].join("\n");
    // A shift from the day before is changed on the day it starts.
    if (!data.canEdit || !s || p.carried) {
      return (
        <div key={key} className={cn(cls, "flex items-center")} style={style} title={title} data-testid="day-bar">
          {body}
        </div>
      );
    }
    return (
      <button
        key={key}
        type="button"
        className={cn(cls, "hover:brightness-95 dark:hover:brightness-125")}
        style={style}
        title={title}
        data-cell={anchor}
        data-testid="day-bar"
        draggable
        onDragStart={(e) => e.dataTransfer.setData("text/shift-id", s.id)}
        onClick={() => onOpenShift(s)}
      >
        {body}
      </button>
    );
  }

  function asideBar(p: Placed<TimelineShift>, line: number, key: string) {
    const position = data.positions.find((q) => q.id === p.shift.positionId)?.name;
    const text = `${clockRange(p.shift.start, p.shift.end)} · ${"id" in p.shift ? (position ?? t("noPosition")) : t("dayView.elsewhere")}`;
    return (
      <div
        key={key}
        className="absolute z-1 flex min-w-11 items-center overflow-hidden rounded-md border bg-muted px-2 text-xs whitespace-nowrap"
        style={{ left: `${x(p.from)}%`, width: `${x(p.to) - x(p.from)}%`, top: line * LINE + 4, height: LINE - 8 }}
        title={text}
        data-testid="day-bar-aside"
      >
        <span className="truncate">{text}</span>
      </div>
    );
  }

  function idleText(st: DayStatus) {
    if (st.kind === "timeOff") return t("cell.timeOff");
    if (st.kind === "unavailable") return t("cell.unavailable");
    return st.kind === "between" ? t("dayView.freeOnly", { range: st.label }) : t("dayView.free");
  }

  const nameCell = "sticky left-0 z-10 w-32 border-r bg-background px-2 text-left font-normal md:w-44";

  return (
    <div data-testid="day-view">
      <div role="group" aria-label={t("days")} className="-mx-4 mb-3 flex gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:grid md:grid-cols-7 md:px-0 print:hidden">
        {data.days.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={d === day}
            onClick={() => onDay(d)}
            className={cn(
              "flex min-h-12 min-w-24 flex-col items-center justify-center rounded-lg border px-2 py-1 text-xs md:min-w-0",
              d === day ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
              d === data.today && d !== day && "border-primary",
            )}
          >
            <span className="font-semibold">{dayLabel(d)}</span>
            <span>{t("dayView.working", { count: working(d) })}</span>
          </button>
        ))}
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="font-medium print:hidden">{dayLabel(day, "long")}</h2>
        {holidays.map((h) => (
          <Badge key={h.name} variant="secondary" data-testid="holiday">
            {h.isStatutory ? "★ " : ""}
            {h.name}
          </Badge>
        ))}
        {data.wages && (
          <span className="text-sm text-muted-foreground print:hidden">
            {t("scheduledWages")}: <span className="tabular-nums">{formatCents(data.wages.byDay[day] ?? 0, data.wages.currency)}</span>
          </span>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border print:overflow-visible" data-testid="day-grid" tabIndex={0} role="region" aria-label={t("dayView.grid", { date: dayLabel(day, "long") })}>
        <table className="w-full table-fixed border-collapse text-sm print:min-w-0! print:text-xs" style={{ minWidth: 176 + hours.length * 48 }}>
          <thead>
            <tr className="bg-muted/50">
              <th scope="col" className={cn(nameCell, "bg-muted py-2 font-medium")}>
                <span className="print:hidden">{t("dayView.peopleOn")}</span>
              </th>
              {hours.map((h) => (
                <th key={h} scope="col" className="border-l py-2 pl-1 text-left text-xs font-normal whitespace-nowrap text-muted-foreground first-of-type:border-l-0">
                  {hourLabel(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="print:hidden" data-testid="day-counts">
            {groups.map(({ position }) => (
              <tr key={position?.id ?? "none"} className="border-t">
                <th scope="row" className={cn(nameCell, "py-1.5")}>
                  <span className="flex items-center gap-1.5">
                    <Dot color={position?.color} />
                    <span className="truncate">{position?.name ?? t("noPosition")}</span>
                  </span>
                </th>
                {hours.map((h) => {
                  const n = fewestOn(counted, position?.id ?? null, h);
                  return (
                    <td
                      key={h}
                      className={cn("border-l text-center tabular-nums", n ? "font-semibold" : "text-muted-foreground")}
                      style={n ? { background: `color-mix(in srgb, ${position?.color ?? "#64748b"} ${Math.min(n * 12, 48)}%, var(--background))` } : undefined}
                    >
                      {n}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {groups.map(({ position, members }) => {
            const openHere = own.filter((p) => !p.shift.membershipId && positionOf(p.shift) === (position?.id ?? null));
            return (
              <tbody key={position?.id ?? "none"} className="border-t-4">
                {members.map((m) => {
                  const mine = own.filter((p) => p.shift.membershipId === m.id);
                  const before = sunday.filter((p) => p.shift.membershipId === m.id);
                  const others = aside.filter((p) => p.shift.membershipId === m.id);
                  const all: Placed<TimelineShift>[] = [...before, ...mine, ...others].sort((a, b) => a.from - b.from);
                  const rows = stack(all);
                  const st = dayStatus(data, m.id, day);
                  const cell = `${m.id}|${day}`;
                  // The quick view opens beside the first shift that can be changed, or the row's text.
                  const anchorAt = all.findIndex((p) => !p.carried && !others.includes(p));
                  const name = <span className={cn("truncate", all.length === 0 && "text-muted-foreground")}>{m.name}</span>;
                  return (
                    <tr key={m.id} className="border-t first:border-t-0 print:break-inside-avoid">
                      <th scope="row" className={cn(nameCell, "py-1")}>
                        <span className="flex items-center gap-1.5">
                          <Dot color={position?.color} />
                          {data.canOpenPeople ? (
                            <Link href={`/b/${data.businessId}/people/${m.id}`} className="inline-flex min-h-11 min-w-0 items-center underline-offset-4 hover:underline md:min-h-0">
                              {name}
                            </Link>
                          ) : (
                            name
                          )}
                        </span>
                        <WeekHours data={data} memberId={m.id} />
                      </th>
                      <td
                        colSpan={hours.length}
                        className={cn("p-0", st.kind === "timeOff" && HATCH_AMBER, st.kind === "unavailable" && HATCH_GREY, dragOver === cell && "bg-primary/10", "print:bg-none")}
                        {...dropProps(day, m.id)}
                      >
                        <div className="relative" style={{ ...(st.kind === "free" || st.kind === "between" ? lines : {}), height: rows.count * LINE }}>
                          {st.kind === "between" && (
                            <div
                              aria-hidden
                              className="absolute inset-y-0 bg-emerald-500/10 print:hidden"
                              style={{ left: `${x(toMinutes(st.from))}%`, width: `${x(toMinutes(st.to)) - x(toMinutes(st.from))}%` }}
                            />
                          )}
                          {data.canEdit && (
                            <button
                              type="button"
                              aria-label={t("addFor", { name: m.name, date: dayLabel(day) })}
                              onClick={() => onAdd(m.id)}
                              className="absolute inset-0 w-full px-3 text-left text-xs text-muted-foreground hover:bg-muted/60 focus-visible:-outline-offset-2 print:hidden"
                            >
                              {all.length === 0 && (
                                <span data-cell={cell} aria-hidden className="rounded bg-background px-1.5 py-1">
                                  {idleText(st)}
                                </span>
                              )}
                            </button>
                          )}
                          {/* A shift that can't be changed here has nothing to anchor to, so the quick view opens at the row's start. */}
                          {all.length > 0 && anchorAt === -1 && <span data-cell={cell} aria-hidden className="absolute top-1/2 left-0" />}
                          {all.map((p, i) => {
                            if (others.includes(p)) return asideBar(p, rows.lines[i], `aside-${i}`);
                            const s = "id" in p.shift ? (p.shift as BoardShift) : undefined;
                            return bar(p, rows.lines[i], s?.id ?? `before-${i}`, s, i === anchorAt ? cell : undefined);
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {openHere.length > 0 && (
                  <tr className="border-t first:border-t-0 print:break-inside-avoid">
                    <th scope="row" className={cn(nameCell, "text-muted-foreground italic")}>
                      <span className="flex items-center gap-1.5">
                        <Dot color={position?.color} />
                        {t("openShifts")}
                      </span>
                    </th>
                    <td colSpan={hours.length} className={cn("p-0", dragOver === `${OPEN}|${day}` && "bg-primary/10")} {...dropProps(day, OPEN)}>
                      {(() => {
                        const rows = stack(openHere);
                        return (
                          <div className="relative" style={{ ...lines, height: rows.count * LINE }}>
                            {openHere.map((p, i) => bar(p, rows.lines[i], p.shift.id, p.shift))}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                )}
              </tbody>
            );
          })}
        </table>
      </div>
      <p className="mt-2 max-w-prose text-xs text-muted-foreground print:hidden">
        {t("dayView.hint")} {data.locations.length > 1 && t("dayView.hintLocations")}
      </p>
    </div>
  );
}

function Dot({ color }: { color?: string }) {
  return <span className="size-2.5 shrink-0 rounded-full" style={{ background: color ?? "#64748b" }} aria-hidden />;
}
