"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Plus, Printer, Send, TriangleAlert, LayoutTemplate, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/app/native-select";
import { useAction } from "@/components/app/use-action";
import type { PanelPosition } from "@/components/app/use-drag-panel";
import { warningText } from "@/components/app/warning-text";
import { clockRange, shortClock } from "@/lib/clock-format";
import { formatCents } from "@/lib/money";
import { isDateKey, weekdayOfKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import { moveShiftAction, publishWeekAction, saveLocationPreferenceAction } from "./actions";
import { dayLabel, HATCH_AMBER, HATCH_GREY, OPEN, statusClass, WeekHours } from "./board-parts";
import { ClearWeek, CopyWeek } from "./copy-week";
import { DayView, groupByPosition } from "./day-view";
import { dayStatus, fmtHours, weekHours, type DayStatus } from "./planning";
import { QuickShift, type Direction, type QuickTarget } from "./quick-shift";
import { ShiftEditor, type EditorSeed } from "./shift-editor";
import { TemplatesDialog } from "./templates-dialog";
import type { BoardData, BoardShift } from "./types";
import { useUndoToast } from "./undo-toast";

const DIRECTION_KEY = "schedule.quick.direction";

function subscribeDirection(cb: () => void) {
  window.addEventListener(DIRECTION_KEY, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(DIRECTION_KEY, cb);
    window.removeEventListener("storage", cb);
  };
}
const readDirection = (): Direction => (window.localStorage.getItem(DIRECTION_KEY) === "person" ? "person" : "day");

/** Positions to show, remembered per business in this browser. Empty means all. */
const POSITIONS_EVENT = "schedule.positions";
const positionsKey = (businessId: string) => `schedule.positions.${businessId}`;
function subscribePositions(cb: () => void) {
  window.addEventListener(POSITIONS_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(POSITIONS_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/**
 * Week or Day (remembered in this browser) and the day being looked at (in this tab).
 * Not in the link: changing the link while the page refreshes after a save makes Next.js
 * reload the page, which closes the quick view.
 */
const VIEW_EVENT = "schedule.view";
const viewKey = (businessId: string) => `schedule.view.${businessId}`;
const dayKey = (businessId: string) => `schedule.day.${businessId}`;
function subscribeView(cb: () => void) {
  window.addEventListener(VIEW_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(VIEW_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function ShiftChip({
  s,
  showLocation,
  memberName,
  onOpen,
  draggable,
}: {
  s: BoardShift;
  showLocation: boolean;
  memberName?: string;
  onOpen?: () => void;
  draggable: boolean;
}) {
  const t = useTranslations("schedule");
  const tw = useTranslations("warnings");
  const warnText = s.warnings.map((w) => warningText(tw, w));
  const body = (
    <>
      <span className="flex items-center gap-1 font-medium tabular-nums">
        <span>
          <span className="whitespace-nowrap">{shortClock(s.start)}–</span>
          <span className="inline-block whitespace-nowrap">{shortClock(s.end)}</span>
        </span>
        {s.warnings.length > 0 && <TriangleAlert className="size-3.5 shrink-0 text-amber-600 print:hidden" aria-label={t("hasWarnings")} />}
      </span>
      {memberName && <span className="block truncate">{memberName}</span>}
      <span className="block truncate text-muted-foreground">
        {[s.positionName, showLocation ? s.locationName : null].filter(Boolean).join(" · ")}
      </span>
      {s.status === "draft" && (
        <Badge variant="outline" className="mt-0.5 h-4 px-1 text-[10px]">
          {t("draft")}
        </Badge>
      )}
      {warnText.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-[11px] leading-tight text-amber-800 dark:text-amber-300 print:hidden" data-testid="shift-warnings">
          {warnText.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </>
  );
  const cls = cn(
    "block w-full rounded-md border-l-4 bg-card px-2 py-1 text-left text-xs shadow-sm ring-1 ring-border",
    s.status === "draft" && "border-dashed bg-muted/40",
    // Past shifts are muted by background, not opacity, so their text keeps its contrast.
    s.past && "bg-muted shadow-none",
    s.warnings.length > 0 && "ring-amber-400 print:ring-border",
    "print:break-inside-avoid print:shadow-none",
  );
  const style = { borderLeftColor: s.color };
  if (!onOpen) {
    return (
      <div className={cls} style={style} data-testid="shift-chip">
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={cn(cls, "min-h-11 hover:bg-muted")}
      style={style}
      onClick={onOpen}
      draggable={draggable}
      onDragStart={(e) => e.dataTransfer.setData("text/shift-id", s.id)}
      data-testid="shift-chip"
    >
      {body}
    </button>
  );
}

export function ScheduleBoard({ data }: { data: BoardData }) {
  const t = useTranslations("schedule");
  const tw = useTranslations("warnings");
  const router = useRouter();
  const sp = useSearchParams();
  const { pending, run } = useAction();
  const undoToast = useUndoToast(data.businessId);
  const [editor, setEditor] = useState<(EditorSeed & { fromQuick?: boolean }) | null>(null);
  const [quick, setQuick] = useState<QuickTarget | null>(null);
  // Once dragged, the quick view stays put through "Save, then next", until it's closed.
  const [quickPosition, setQuickPosition] = useState<PanelPosition | null>(null);
  const closeQuick = () => {
    setQuick(null);
    setQuickPosition(null);
  };
  // Remembered per browser: some schedulers go across the week, others down the list.
  const direction: Direction = useSyncExternalStore(subscribeDirection, readDirection, () => "day");
  const chooseDirection = (d: Direction) => {
    window.localStorage.setItem(DIRECTION_KEY, d);
    window.dispatchEvent(new Event(DIRECTION_KEY));
  };
  const planning = data.canEdit && !!data.planning;
  const [publishOpen, setPublishOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const dayView = useSyncExternalStore(subscribeView, () => window.localStorage.getItem(viewKey(data.businessId)) === "day", () => false);
  const lastDay = useSyncExternalStore(subscribeView, () => window.sessionStorage.getItem(dayKey(data.businessId)) ?? "", () => "");
  // The day last looked at; in another week, today or else the same weekday.
  const day = data.days.includes(lastDay) ? lastDay : data.days.includes(data.today) ? data.today : data.days[isDateKey(lastDay) ? (weekdayOfKey(lastDay) + 6) % 7 : 0];
  const setDay = (d: string) => {
    window.sessionStorage.setItem(dayKey(data.businessId), d);
    window.dispatchEvent(new Event(VIEW_EVENT));
  };
  const setDayView = (on: boolean) => {
    window.localStorage.setItem(viewKey(data.businessId), on ? "day" : "week");
    window.dispatchEvent(new Event(VIEW_EVENT));
  };
  const [dragOver, setDragOver] = useState<string | null>(null);

  const storedPositions = useSyncExternalStore(
    subscribePositions,
    () => window.localStorage.getItem(positionsKey(data.businessId)) ?? "",
    () => "",
  );
  // Only positions somebody here has or works this week, and only worth a filter with two or more.
  const used = new Set([...data.members.flatMap((m) => m.positionIds), ...data.shifts.map((s) => s.positionId)]);
  const filterChoices = data.positions.filter((p) => used.has(p.id));
  const picked = storedPositions.split(",").filter((id) => filterChoices.some((p) => p.id === id));
  const filtering = filterChoices.length > 1 && picked.length > 0;
  const setPicked = (ids: string[]) => {
    window.localStorage.setItem(positionsKey(data.businessId), ids.join(","));
    window.dispatchEvent(new Event(POSITIONS_EVENT));
  };
  const shown = (s: BoardShift) => !filtering || (!!s.positionId && picked.includes(s.positionId));
  // People with a chosen position, and anyone working one of its shifts this week.
  const visibleMembers = filtering
    ? data.members.filter((m) => m.positionIds.some((id) => picked.includes(id)) || data.shifts.some((s) => s.membershipId === m.id && shown(s)))
    : data.members;
  const pickedNames = filterChoices.filter((p) => picked.includes(p.id)).map((p) => p.name);
  const visibleDrafts = data.shifts.some((s) => s.status === "draft" && shown(s) && (!dayView || s.date === day));

  const all = data.scope.selected === "all";
  const showLocation = all || data.locations.length > 1;
  const base = `/b/${data.businessId}/schedule`;
  const href = (params: Record<string, string>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(params)) q.set(k, v);
    return `${base}?${q.toString()}`;
  };
  const nameOf = new Map(data.members.map((m) => [m.id, m.name]));
  const weekWarnings = data.shifts.filter((s) => s.warnings.length > 0);
  const openDrafts = data.shifts.filter((s) => s.status === "draft" && !s.membershipId && !s.started).length;
  const holidayOn = (d: string) => data.holidays.filter((h) => h.date === d);

  function onDrop(e: React.DragEvent, date: string, rowId: string) {
    e.preventDefault();
    setDragOver(null);
    const id = e.dataTransfer.getData("text/shift-id");
    const shift = data.shifts.find((s) => s.id === id);
    const membershipId = rowId === OPEN ? null : rowId;
    if (!shift || (shift.date === date && shift.membershipId === membershipId)) return;
    run(
      () => moveShiftAction(data.businessId, { id, date, membershipId, seen: shift.version }),
      (r) => {
        router.refresh();
        // Changed by someone else since this page loaded: not moved, and the refresh shows why.
        if (r.conflict) return void toast.error(t("conflict.notMoved"));
        undoToast(t("moved"), { revert: { shift, updatedAt: r.updatedAt } });
      },
    );
  }

  const groups = dayView ? groupByPosition(data, visibleMembers, shown, filtering ? picked : []) : [];
  // "Save, then next" follows the order of the names on screen.
  const peopleInOrder = dayView ? groups.flatMap((g) => g.members) : visibleMembers;
  // The quick view is made for larger screens; phones use the full editor, as in the day list.
  const quickFits = () => planning && window.matchMedia("(min-width: 768px)").matches;
  const dropProps = (date: string, rowId: string): React.HTMLAttributes<HTMLElement> =>
    data.canEdit
      ? {
          onDragOver: (e) => {
            e.preventDefault();
            setDragOver(`${rowId}|${date}`);
          },
          onDragLeave: () => setDragOver(null),
          onDrop: (e) => onDrop(e, date, rowId),
        }
      : {};

  const rows = [{ id: OPEN, name: t("openShifts") }, ...visibleMembers.map((m) => ({ id: m.id, name: m.name }))];
  const loaded = data.wages && data.wages.burdenPercent !== null ? Math.round(data.wages.week * (1 + data.wages.burdenPercent / 100)) : null;

  return (
    <div className="print-schedule">
      {/* Printed instead of the controls: what this sheet is. */}
      <div className="mb-3 hidden print:block" data-testid="print-header">
        <p className="text-lg font-semibold">
          {data.businessName} · {data.locations.map((l) => l.name).join(", ")}
        </p>
        <p className="text-sm">
          {[dayView ? dayLabel(day, "long") : t("weekOf", { date: dayLabel(data.weekStart, "long") }), filtering ? pickedNames.join(", ") : null, t("print.printedOn", { date: dayLabel(data.today, "long") })]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {visibleDrafts && <p className="text-sm">{t("print.drafts")}</p>}
      </div>
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <h1 className="mr-auto text-xl font-semibold md:text-2xl">{t("title")}</h1>
        <Button variant="outline" className="hidden md:inline-flex" onClick={() => window.print()}>
          <Printer aria-hidden />
          {t("print.button")}
        </Button>
        <Link href={`${base}?view=mine`} className="inline-flex h-11 items-center rounded-lg border px-3 text-sm md:h-9">
          {t("myShifts")}
        </Link>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <div className="flex items-center gap-1">
          <Link href={href({ week: data.prevWeek })} aria-label={t("prevWeek")} className="inline-flex size-11 items-center justify-center rounded-lg border md:size-9">
            <ChevronLeft className="size-4" />
          </Link>
          <Link href={href({ week: data.thisWeek })} className="inline-flex h-11 items-center rounded-lg border px-3 text-sm md:h-9">
            {t("weekOf", { date: dayLabel(data.weekStart, "long") })}
          </Link>
          <Link href={href({ week: data.nextWeek })} aria-label={t("nextWeek")} className="inline-flex size-11 items-center justify-center rounded-lg border md:size-9">
            <ChevronRight className="size-4" />
          </Link>
        </div>
        <div role="group" aria-label={t("dayView.view")} className="inline-flex rounded-lg border p-0.5">
          {[false, true].map((on) => (
            <button
              key={String(on)}
              type="button"
              aria-pressed={dayView === on}
              onClick={() => setDayView(on)}
              className={cn("min-h-11 min-w-14 rounded-md px-3 text-sm md:min-h-7.5", dayView === on ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
            >
              {on ? t("dayView.day") : t("dayView.week")}
            </button>
          ))}
        </div>
        {data.scope.showSwitcher && (
          <NativeSelect
            aria-label={t("locationSwitcher")}
            className="w-auto min-w-40"
            value={data.scope.selected ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              run(() => saveLocationPreferenceAction(data.businessId, { value }), () => router.push(href({ loc: value })));
            }}
          >
            {data.scope.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
            <option value="all">{t("allLocations")}</option>
          </NativeSelect>
        )}
        {data.canEdit && (
          <div className="flex flex-wrap gap-2 md:ml-auto">
            <Button variant="outline" onClick={() => setEditor({ date: day })}>
              <Plus aria-hidden />
              {t("addShift")}
            </Button>
            <CopyWeek data={data} />
            <ClearWeek data={data} />
            <Button variant="outline" onClick={() => setTemplatesOpen(true)}>
              <LayoutTemplate aria-hidden />
              {t("templates")}
            </Button>
            {data.canPublish && (
              <Button onClick={() => setPublishOpen(true)} disabled={data.draftCount === 0}>
                <Send aria-hidden />
                {t("publish", { count: data.draftCount })}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Scheduled wages (§5.3) — never labelled "labour cost". */}
      {data.wages && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted/50 px-3 py-2 text-sm print:hidden" data-testid="scheduled-wages">
          <span>
            {t("scheduledWages")}: <strong className="tabular-nums">{formatCents(data.wages.week, data.wages.currency)}</strong>
          </span>
          {loaded !== null && (
            <span className="inline-flex items-center gap-1">
              · {t("loadedCost")}: <strong className="tabular-nums">{formatCents(loaded, data.wages.currency)}</strong>
              <span title={data.wages.burdenNote || t("burdenDefault", { percent: data.wages.burdenPercent! })} className="inline-flex">
                <Info className="size-4 text-muted-foreground" aria-hidden />
                <span className="sr-only">{data.wages.burdenNote || t("burdenDefault", { percent: data.wages.burdenPercent! })}</span>
              </span>
            </span>
          )}
          {data.wages.missingWage > 0 && <span className="text-amber-700">{t("missingWage", { count: data.wages.missingWage })}</span>}
        </div>
      )}

      {filterChoices.length > 1 && (
        <div role="group" aria-label={t("filter.label")} className="mb-3 flex flex-wrap items-center gap-1 print:hidden" data-testid="position-filter">
          {[{ id: null, name: t("filter.all"), color: null }, ...filterChoices].map((p) => {
            const on = p.id === null ? !filtering : picked.includes(p.id);
            return (
              <button
                key={p.id ?? "all"}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(p.id === null ? [] : on ? picked.filter((x) => x !== p.id) : [...picked, p.id])}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm md:min-h-8 md:text-xs",
                  on ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
                )}
              >
                {p.color && <span className="size-2 rounded-full ring-1 ring-background" style={{ background: p.color }} aria-hidden />}
                {p.name}
              </button>
            );
          })}
        </div>
      )}

      {planning && !dayView && (
        <ul className="mb-2 hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground md:flex print:hidden" aria-label={t("legend.title")}>
          <li className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-background ring-1 ring-border" aria-hidden />
            {t("legend.free")}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-emerald-100 ring-1 ring-emerald-300 dark:bg-emerald-950" aria-hidden />
            {t("legend.some")}
          </li>
          <li className="flex items-center gap-1.5">
            <span className={cn("size-3 rounded-sm ring-1 ring-border", HATCH_GREY)} aria-hidden />
            {t("legend.unavailable")}
          </li>
          <li className="flex items-center gap-1.5">
            <span className={cn("size-3 rounded-sm ring-1 ring-amber-300", HATCH_AMBER)} aria-hidden />
            {t("legend.timeOff")}
          </li>
          <li className="ml-auto">{t("legend.hint")}</li>
        </ul>
      )}

      {dayView ? (
        <DayView
          data={data}
          day={day}
          groups={groups}
          shown={shown}
          showLocation={showLocation}
          dragOver={dragOver}
          onDay={setDay}
          onOpenShift={(s) => (s.membershipId && quickFits() ? setQuick({ memberId: s.membershipId, date: s.date, shift: s }) : setEditor({ shift: s }))}
          onAdd={(memberId) => (quickFits() ? setQuick({ memberId, date: day }) : setEditor({ date: day, membershipId: memberId }))}
          dropProps={dropProps}
        />
      ) : (
        <>
      {/* Desktop grid: employees × days */}
      <div className="hidden overflow-x-auto rounded-lg border md:block print:block print:overflow-visible" data-testid="schedule-grid" tabIndex={0} role="region" aria-label={t("weekGrid")}>
        <table className="w-full min-w-[900px] table-fixed border-collapse text-sm print:min-w-0 print:text-xs">
          <thead>
            <tr className="bg-muted/50">
              <th className="w-40 p-2 text-left font-medium">{t("employee")}</th>
              {data.days.map((d) => (
                <th key={d} className={cn("p-2 text-left font-medium", d === data.today && "bg-primary/5")}>
                  <span className="block">{dayLabel(d)}</span>
                  {holidayOn(d).map((h) => (
                    <Badge key={h.name} variant="secondary" className="mt-1 max-w-full truncate" data-testid="holiday">
                      {h.isStatutory ? "★ " : ""}
                      {h.name}
                    </Badge>
                  ))}
                  {data.wages && (
                    <span className="block text-xs font-normal text-muted-foreground tabular-nums print:hidden">{formatCents(data.wages.byDay[d] ?? 0, data.wages.currency)}</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top print:break-inside-avoid">
                <th scope="row" className="p-2 text-left font-normal">
                  {r.id === OPEN ? (
                    <span className="text-muted-foreground italic">{r.name}</span>
                  ) : data.canOpenPeople ? (
                    <Link href={`/b/${data.businessId}/people/${r.id}`} className="underline-offset-4 hover:underline">
                      {r.name}
                    </Link>
                  ) : (
                    r.name
                  )}
                  {r.id !== OPEN && <WeekHours data={data} memberId={r.id} />}
                </th>
                {data.days.map((d) => {
                  const cellKey = `${r.id}|${d}`;
                  const cell = data.shifts.filter((s) => s.date === d && (r.id === OPEN ? !s.membershipId : s.membershipId === r.id) && shown(s));
                  // People's cells open the quick view; open shifts keep the full editor.
                  const usesQuick = planning && r.id !== OPEN;
                  const st: DayStatus = usesQuick ? dayStatus(data, r.id, d) : { kind: "free" };
                  const active = quick?.memberId === r.id && quick.date === d;
                  const label = st.kind === "between" ? t("cell.only", { range: st.label }) : st.kind === "unavailable" ? t("cell.unavailable") : st.kind === "timeOff" ? t("cell.timeOff") : null;
                  return (
                    <td
                      key={d}
                      data-cell={cellKey}
                      className={cn(
                        "space-y-1 p-1",
                        d === data.today && "bg-primary/5",
                        statusClass(st),
                        dragOver === cellKey && "bg-primary/10",
                        active && "outline-2 -outline-offset-2 outline-primary",
                        "print:bg-transparent print:bg-none",
                      )}
                      {...dropProps(d, r.id)}
                    >
                      {cell.map((s) => (
                        <ShiftChip
                          key={s.id}
                          s={s}
                          showLocation={showLocation}
                          onOpen={data.canEdit ? () => (usesQuick ? setQuick({ memberId: r.id, date: d, shift: s }) : setEditor({ shift: s })) : undefined}
                          draggable={data.canEdit}
                        />
                      ))}
                      {data.canEdit && (
                        <button
                          type="button"
                          aria-label={t("addFor", { name: r.name, date: dayLabel(d) })}
                          className={cn(
                            "flex w-full items-center justify-center rounded text-muted-foreground hover:bg-muted/70 print:hidden",
                            cell.length === 0 && usesQuick ? "min-h-12 text-xs" : "h-6",
                            (cell.length > 0 || !label) && "opacity-0 hover:opacity-100 focus:opacity-100",
                          )}
                          onClick={() => (usesQuick ? setQuick({ memberId: r.id, date: d }) : setEditor({ date: d, membershipId: r.id === OPEN ? null : r.id }))}
                        >
                          {cell.length === 0 && label ? <span aria-hidden>{label}</span> : <Plus className="size-3" aria-hidden />}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: day list */}
      <div className="md:hidden print:hidden" data-testid="schedule-day-list">
        <div className="-mx-4 mb-3 flex gap-1 overflow-x-auto px-4 pb-1" role="tablist" aria-label={t("days")}>
          {data.days.map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={d === day}
              onClick={() => setDay(d)}
              className={cn(
                "flex min-h-12 min-w-12 flex-col items-center justify-center rounded-lg border px-2 text-xs",
                d === day ? "border-primary bg-primary text-primary-foreground" : "bg-background",
              )}
            >
              <span>{dayLabel(d).split(",")[0]}</span>
              <span className="font-semibold">{Number(d.slice(8))}</span>
            </button>
          ))}
        </div>
        <h2 className="mb-2 font-medium">{dayLabel(day, "long")}</h2>
        {holidayOn(day).map((h) => (
          <p key={h.name} className="mb-2 text-sm" data-testid="holiday">
            <Badge variant="secondary">{h.isStatutory ? "★ " : ""}{h.name}</Badge>
          </p>
        ))}
        {data.wages && (
          <p className="mb-2 text-sm text-muted-foreground">
            {t("scheduledWages")}: <span className="tabular-nums">{formatCents(data.wages.byDay[day] ?? 0, data.wages.currency)}</span>
          </p>
        )}
        {(() => {
          const list = data.shifts.filter((s) => s.date === day && shown(s)).sort((a, b) => a.start.localeCompare(b.start));
          if (!list.length) return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t("noShiftsDay")}</p>;
          return (
            <ul className="space-y-2">
              {list.map((s) => (
                <li key={s.id}>
                  <ShiftChip
                    s={s}
                    showLocation={showLocation}
                    memberName={
                      s.membershipId
                        ? [nameOf.get(s.membershipId) ?? "—", planning ? t("weekHoursThis", { hours: fmtHours(weekHours(data, s.membershipId)) }) : null].filter(Boolean).join(" · ")
                        : t("openShift")
                    }
                    onOpen={data.canEdit ? () => setEditor({ shift: s }) : undefined}
                    draggable={false}
                  />
                </li>
              ))}
            </ul>
          );
        })()}
      </div>
        </>
      )}

      {quick && (
        <QuickShift
          key={`${quick.memberId}|${quick.date}|${quick.shift?.id ?? "new"}|${quick.draft ? "draft" : ""}`}
          // "Save, then next" moves through the people on screen.
          data={filtering || dayView ? { ...data, members: peopleInOrder } : data}
          target={quick}
          direction={direction}
          placed={quickPosition}
          onPlaced={setQuickPosition}
          onDirection={chooseDirection}
          onClose={closeQuick}
          onOpenCell={(memberId, date) => {
            if (dayView) setDay(date);
            setQuick({ memberId, date });
          }}
          onFullDetails={(target, draft) => {
            closeQuick();
            setEditor({ shift: target.shift, date: target.date, membershipId: target.memberId, draft, fromQuick: true });
          }}
        />
      )}
      {editor && (
        <ShiftEditor
          key={editor.shift?.id ?? `${editor.date}-${editor.membershipId}`}
          data={data}
          seed={editor}
          onClose={() => setEditor(null)}
          onBack={
            editor.fromQuick
              ? ({ membershipId, date, draft }) => {
                  const keep = editor.shift && editor.shift.membershipId === membershipId && editor.shift.date === date ? editor.shift : undefined;
                  setEditor(null);
                  if (visibleMembers.some((m) => m.id === membershipId) && data.days.includes(date)) setQuick({ memberId: membershipId, date, shift: keep, draft });
                }
              : undefined
          }
        />
      )}
      {templatesOpen && <TemplatesDialog data={data} onClose={() => setTemplatesOpen(false)} />}

      {/* Publish confirmation lists every warning in the week (§5.1). */}
      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("publishTitle", { date: dayLabel(data.weekStart, "long") })}</DialogTitle>
            <DialogDescription>{t("publishBody", { count: data.draftCount })}</DialogDescription>
          </DialogHeader>
          {openDrafts > 0 && (
            <p className="text-sm" data-testid="publish-open">
              {t("publishOpen", { count: openDrafts })}
            </p>
          )}
          {weekWarnings.length > 0 ? (
            <div className="space-y-2" data-testid="publish-warnings">
              <p className="flex items-center gap-2 font-medium text-amber-800 dark:text-amber-300">
                <TriangleAlert className="size-4" aria-hidden />
                {t("publishWarnings", { count: weekWarnings.length })}
              </p>
              <ul className="space-y-2 text-sm">
                {weekWarnings.map((s) => (
                  <li key={s.id} className="rounded-md border p-2">
                    <span className="font-medium">
                      {dayLabel(s.date)} {clockRange(s.start, s.end)} · {s.membershipId ? nameOf.get(s.membershipId) : t("openShift")}
                    </span>
                    <ul className="list-disc pl-5 text-amber-900 dark:text-amber-200">
                      {s.warnings.map((w, i) => (
                        <li key={i}>{warningText(tw, w)}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">{t("publishAnyway")}</p>
            </div>
          ) : (
            <p className="text-sm">{t("publishNoWarnings")}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishOpen(false)}>
              {t("cancel")}
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                run(
                  () => publishWeekAction(data.businessId, { weekStart: data.weekStart, locationIds: data.locations.map((l) => l.id) }),
                  () => {
                    setPublishOpen(false);
                    router.refresh();
                  },
                  { success: t("published") },
                )
              }
            >
              {t("confirmPublish")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
