"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown, ArrowRight, GripVertical, Maximize2, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTitle } from "@/components/ui/popover";
import { NativeSelect } from "@/components/app/native-select";
import { TimeInput } from "@/components/app/time-input";
import { useAction } from "@/components/app/use-action";
import { dragHandleClass, useDragPanel, type PanelPosition } from "@/components/app/use-drag-panel";
import { warningText } from "@/components/app/warning-text";
import { shiftHours, type Suggestion } from "@/lib/shift-suggestions";
import type { ScheduleWarning } from "@/lib/schedule-warnings";
import { clockRange, shortClock } from "@/lib/clock-format";
import { cn } from "@/lib/utils";
import { createShiftsAction, deleteShiftAction, previewWarningsAction, updateShiftAction } from "./actions";
import { ConflictNotice, type Conflict } from "./conflict-notice";
import { dayStatus, defaultLocation, fmtHours, nextCell, paidOf, suggestionsFor, weekHours } from "./planning";
import type { BoardData, BoardShift } from "./types";
import { useUndoToast } from "./undo-toast";

export interface QuickDraft {
  start: string;
  end: string;
  breakMinutes: number;
  positionId: string | null;
  locationId: string;
}

export interface QuickTarget {
  memberId: string;
  date: string;
  shift?: BoardShift;
  /** Values carried back from the full details view. */
  draft?: QuickDraft;
}

export type Direction = "day" | "person";

const cellSelector = (memberId: string, date: string) => `[data-cell="${memberId}|${date}"]`;

/**
 * The quick view for one person on one day: suggested hours, editable times and role,
 * live warnings (never blocking), "same hours on" other days, and Save-then-next.
 */
export function QuickShift({
  data,
  target,
  direction,
  placed,
  onPlaced,
  onDirection,
  onClose,
  onOpenCell,
  onFullDetails,
}: {
  data: BoardData;
  target: QuickTarget;
  direction: Direction;
  /** Where the user dragged the panel; null keeps it beside the cell. */
  placed: PanelPosition | null;
  onPlaced: (pos: PanelPosition) => void;
  onDirection: (d: Direction) => void;
  onClose: () => void;
  onOpenCell: (memberId: string, date: string) => void;
  onFullDetails: (target: QuickTarget, draft: QuickDraft) => void;
}) {
  const t = useTranslations("schedule.quick");
  const ts = useTranslations("schedule");
  const tw = useTranslations("warnings");
  const locale = useLocale();
  const router = useRouter();
  const undoToast = useUndoToast(data.businessId);
  const { pending, run } = useAction();
  const { position, panelRef, handleRef, handleProps } = useDragPanel(placed, onPlaced);
  const { memberId, date, shift } = target;
  const member = data.members.find((m) => m.id === memberId)!;
  const status = dayStatus(data, memberId, date);
  const weekday = (d: string, style: "long" | "short" = "long") =>
    new Intl.DateTimeFormat(locale, { weekday: style, timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

  const [locationId, setLocationId] = useState(target.draft?.locationId ?? defaultLocation(data, memberId, shift));
  const suggestions = useMemo(() => suggestionsFor(data, memberId, date, locationId, shift?.id), [data, memberId, date, locationId, shift?.id]);
  const first = suggestions[0];
  const [v, setV] = useState<Omit<QuickDraft, "locationId">>(() => {
    if (target.draft) return target.draft;
    if (shift) return { start: shift.start, end: shift.end, breakMinutes: shift.breakMinutes, positionId: shift.positionId };
    if (first) return { start: first.start, end: first.end, breakMinutes: first.breakMinutes, positionId: first.positionId };
    if (status.kind === "between") return { start: status.from, end: status.to === "24:00" ? "00:00" : status.to, breakMinutes: 0, positionId: member.positionIds[0] ?? null };
    return { start: "09:00", end: "17:00", breakMinutes: 0, positionId: member.positionIds[0] ?? null };
  });
  const [sameDays, setSameDays] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<ScheduleWarning[]>(shift?.warnings ?? []);
  const draft: QuickDraft = { ...v, locationId };
  const valid = /^\d{2}:\d{2}$/.test(v.start) && /^\d{2}:\d{2}$/.test(v.end) && v.start !== v.end;

  const payload = (d: string) => ({
    date: d,
    start: v.start,
    end: v.end,
    breakMinutes: v.breakMinutes,
    locationId,
    positionId: v.positionId,
    membershipId: memberId,
    notes: d === date ? (shift?.notes ?? "") : "",
    geofenceOverride: d === date ? (shift?.geofenceOverride ?? null) : null,
  });

  // Warnings as you type (§5.1): shown, never blocking.
  const seq = useRef(0);
  const probe = JSON.stringify([v, locationId]);
  useEffect(() => {
    if (!valid || !locationId) return;
    const n = ++seq.current;
    const timer = setTimeout(async () => {
      const res = await previewWarningsAction(data.businessId, { ...payload(date), id: shift?.id ?? null });
      if (n === seq.current && res.ok) setWarnings(res.data.warnings);
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `probe` covers the draft
  }, [probe, valid, data.businessId, date, shift?.id]);

  const hours = valid ? paidOf(v) : 0;
  const before = weekHours(data, memberId, shift?.id);
  const minPaid = data.planning?.minPaidHours ?? null;
  const next = nextCell(data, memberId, date, direction);
  const nextLabel = next
    ? next.memberId === memberId
      ? weekday(next.date)
      : next.date === date
        ? (data.members.find((m) => m.id === next.memberId)?.name ?? "")
        : `${data.members.find((m) => m.id === next.memberId)?.name ?? ""}, ${weekday(next.date, "short")}`
    : null;
  const dayAfter = nextCell(data, memberId, date, "day");
  const personAfter = nextCell(data, memberId, date, "person");

  const positionChoices = [...new Set([...member.positionIds, ...(v.positionId ? [v.positionId] : [])])]
    .map((id) => data.positions.find((p) => p.id === id))
    .filter((p): p is BoardData["positions"][number] => !!p);
  const posName = (id: string | null) => data.positions.find((p) => p.id === id)?.name ?? ts("noPosition");

  function pick(s: Suggestion) {
    setV({ start: s.start, end: s.end, breakMinutes: s.breakMinutes, positionId: s.positionId });
  }

  function tags(s: Suggestion) {
    const out: string[] = [];
    if (s.source === "lastWeek") out.push(t("tagLastWeek", { day: weekday(date) }));
    if (s.source === "template" && s.templateName) out.push(t("tagTemplate", { name: s.templateName }));
    if (s.source === "lastWeek" && s.templateName) out.push(s.templateName);
    if (s.source === "availability") out.push(t("tagAllFree"));
    if (s.fitted) out.push(t("tagFitted"));
    return out.join(" · ");
  }
  function caution(s: Suggestion) {
    if (s.blocked === "timeOff") return tw("timeOff");
    if (s.blocked === "unavailable") return tw("unavailableDay");
    if (s.outsideMinutes > 0) return t("outside", { hours: fmtHours(s.outsideMinutes / 60) });
    return null;
  }

  // Someone else changed the shift after this opened: shown, never saved over silently.
  const [conflict, setConflict] = useState<(Conflict & { moveOn: boolean }) | null>(null);

  function save(moveOn: boolean, force = false) {
    if (!valid) return;
    const others = sameDays.filter((d) => d !== date);
    const total = 1 + others.length;
    run<{ updatedAt: string | null; ids: string[]; conflict?: Conflict["info"] }>(
      async () => {
        let updatedAt: string | null = null;
        if (shift) {
          const r = await updateShiftAction(data.businessId, { ...payload(date), id: shift.id, seen: force ? undefined : shift.version });
          if (!r.ok) return r;
          // Nothing else is created until the scheduler decides.
          if (r.data.conflict) return { ok: true, data: { updatedAt, ids: [], conflict: r.data.conflict } };
          updatedAt = r.data.updatedAt;
          if (!others.length) return { ok: true, data: { updatedAt, ids: [] } };
        }
        const r = await createShiftsAction(data.businessId, { shifts: (shift ? others : [date, ...others]).map(payload) });
        return r.ok ? { ok: true, data: { updatedAt, ids: r.data.ids } } : r;
      },
      ({ updatedAt, ids, conflict: found }) => {
        if (found) return setConflict({ action: "save", info: found, moveOn });
        const message = total > 1 ? t("savedMany", { count: total }) : shift ? ts("saved") : ts("created");
        if (shift && updatedAt) undoToast(message, { revert: { shift, updatedAt }, removeIds: ids });
        else if (ids.length > 1) undoToast(message, { removeIds: ids });
        else toast.success(message);
        router.refresh();
        if (moveOn && next) onOpenCell(next.memberId, next.date);
        else onClose();
      },
    );
  }

  function remove(force = false) {
    if (!shift) return;
    run(
      () => deleteShiftAction(data.businessId, { id: shift.id, seen: force ? undefined : shift.version }),
      (r) => {
        if (r.conflict) return setConflict({ action: "delete", info: r.conflict, moveOn: false });
        router.refresh();
        onClose();
        undoToast(ts("deleted"), { restoreIds: [shift.id] });
      },
    );
  }

  const otherDays = data.days.filter((d) => d !== date);
  const busyOn = (d: string) => data.shifts.some((s) => s.membershipId === memberId && s.date === d);

  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverContent
        anchor={() => document.querySelector(cellSelector(memberId, date))}
        side="right"
        align="start"
        ref={panelRef}
        position={position}
        className="flex w-[400px] flex-col overflow-hidden p-0"
        initialFocus={() => document.getElementById("qs-start")}
        data-testid="quick-shift"
      >
        <form
          noValidate
          className="flex min-h-0 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            save(true);
          }}
        >
          <div ref={handleRef} {...handleProps} title={ts("dragToMove")} className={cn("flex items-start gap-2 border-b p-3", dragHandleClass)} data-testid="drag-handle">
            <GripVertical className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="mr-auto min-w-0">
              <PopoverTitle className="truncate text-base">
                {member.name} · {weekday(date)} {Number(date.slice(8))}
              </PopoverTitle>
              <span
                className={cn(
                  "mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                  status.kind === "free" && "bg-muted text-foreground",
                  status.kind === "between" && "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
                  status.kind === "unavailable" && "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100",
                  status.kind === "timeOff" && "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
                )}
                data-testid="quick-availability"
              >
                {status.kind === "free"
                  ? t("freeAllDay")
                  : status.kind === "between"
                    ? t("freeBetween", { from: shortClock(status.from), to: shortClock(status.to) })
                    : status.kind === "unavailable"
                      ? t("unavailable")
                      : t("timeOff")}
              </span>
            </div>
            {shift && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={ts("delete")}
                disabled={pending}
                onClick={() => remove()}
              >
                <Trash2 aria-hidden />
              </Button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 px-3 pt-3">
            <div className="space-y-1">
              <Label htmlFor="qs-start">{ts("start")}</Label>
              <TimeInput id="qs-start" value={v.start} onChange={(start) => setV((x) => ({ ...x, start }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qs-end">{ts("end")}</Label>
              <TimeInput id="qs-end" value={v.end} onChange={(end) => setV((x) => ({ ...x, end }))} />
            </div>
          </div>

          <div className="min-h-0 space-y-3 overflow-y-auto p-3">
            {suggestions.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">{t("suggested")}</p>
                <ul className="space-y-1" data-testid="quick-suggestions">
                  {suggestions.map((s) => {
                    const on = s.start === v.start && s.end === v.end && s.positionId === v.positionId;
                    const warn = caution(s);
                    return (
                      <li key={`${s.start}-${s.end}-${s.positionId}`}>
                        <button
                          type="button"
                          onClick={() => pick(s)}
                          aria-pressed={on}
                          className={cn(
                            "w-full rounded-lg border px-2.5 py-1.5 text-left hover:bg-muted",
                            on && "border-primary bg-primary/5 ring-1 ring-primary",
                          )}
                        >
                          <span className="flex items-baseline gap-2">
                            <span className="font-medium tabular-nums">
                              {clockRange(s.start, s.end)}
                            </span>
                            <span className="truncate text-muted-foreground">
                              {posName(s.positionId)} · {fmtHours(shiftHours(s))}h
                            </span>
                          </span>
                          {tags(s) && <span className="block text-xs text-muted-foreground">{tags(s)}</span>}
                          {s.coverage && (
                            <span className="block text-xs text-sky-800 dark:text-sky-300">
                              {t("thin", { position: posName(s.positionId), now: s.coverage.now, was: s.coverage.was, day: weekday(date) })}
                            </span>
                          )}
                          {warn && <span className="block text-xs text-amber-800 dark:text-amber-300">⚠ {warn}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {positionChoices.length > 0 && positionChoices.length <= 4 ? (
              <div role="group" aria-label={ts("position")} className="flex flex-wrap gap-1">
                {positionChoices.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={v.positionId === p.id}
                    onClick={() => setV((x) => ({ ...x, positionId: p.id }))}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs",
                      v.positionId === p.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                    )}
                  >
                    <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
                    {p.name}
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="qs-position">{ts("position")}</Label>
                <NativeSelect id="qs-position" value={v.positionId ?? ""} onChange={(e) => setV((x) => ({ ...x, positionId: e.target.value || null }))}>
                  <option value="">{ts("noPosition")}</option>
                  {data.positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}

            {data.locations.length > 1 && (
              <div className="space-y-1">
                <Label htmlFor="qs-location">{ts("location")}</Label>
                <NativeSelect id="qs-location" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  {data.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}

            {valid && (
              <p className="text-xs text-muted-foreground" data-testid="quick-summary">
                {t("summary", {
                  hours: fmtHours(hours),
                  name: member.name.split(" ")[0],
                  before: fmtHours(before),
                  after: fmtHours(before + hours * (1 + sameDays.length)),
                })}
                {" · "}
                {v.breakMinutes ? ts("breakShort", { minutes: v.breakMinutes }) : t("noBreak")}
              </p>
            )}

            {(warnings.length > 0 || (minPaid !== null && valid && hours < minPaid)) && (
              <ul className="space-y-0.5 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50" data-testid="quick-warnings">
                {warnings.map((w, i) => (
                  <li key={i} className="flex gap-1.5">
                    <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                    {warningText(tw, w)}
                  </li>
                ))}
                {minPaid !== null && valid && hours < minPaid && (
                  <li className="flex gap-1.5">
                    <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                    {t("underMinimum", { hours: fmtHours(minPaid) })}
                  </li>
                )}
              </ul>
            )}

            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">{t("sameHoursOn")}</p>
              <div role="group" aria-label={t("sameHoursOn")} className="flex flex-wrap gap-1">
                {otherDays.map((d) => {
                  const on = sameDays.includes(d);
                  const busy = busyOn(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      title={busy ? t("alreadyWorking") : undefined}
                      onClick={() => setSameDays((x) => (on ? x.filter((y) => y !== d) : [...x, d]))}
                      className={cn(
                        "relative inline-flex min-h-9 min-w-11 items-center justify-center rounded-md border px-2 text-xs",
                        on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                      )}
                    >
                      {weekday(d, "short")}
                      {busy && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-amber-500" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            </div>

            {dayAfter && personAfter && (
              <div className="flex flex-wrap items-center gap-1 text-xs">
                <span className="text-muted-foreground">{t("afterSaving")}</span>
                <div role="group" aria-label={t("afterSaving")} className="inline-flex rounded-md border p-0.5">
                  {(
                    [
                      ["day", <ArrowRight key="d" className="size-3" aria-hidden />, t("nextDay")],
                      ["person", <ArrowDown key="p" className="size-3" aria-hidden />, t("nextPerson")],
                    ] as const
                  ).map(([d, icon, label]) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={direction === d}
                      onClick={() => onDirection(d)}
                      className={cn("inline-flex min-h-7 items-center gap-1 rounded px-2", direction === d ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                    >
                      {label}
                      {icon}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {conflict && (
            <ConflictNotice
              className="mx-3 mb-3"
              conflict={conflict}
              pending={pending}
              onForce={() => (conflict.action === "save" ? save(conflict.moveOn, true) : remove(true))}
              onDiscard={() => {
                router.refresh();
                onClose();
              }}
            />
          )}
          <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 p-3">
            <Button type="button" variant="ghost" size="sm" className="mr-auto" onClick={() => onFullDetails(target, draft)}>
              <Maximize2 aria-hidden />
              {t("fullDetails")}
            </Button>
            {next && (
              <Button type="button" variant="outline" size="sm" disabled={pending || !valid} onClick={() => save(false)}>
                {ts("save")}
              </Button>
            )}
            <Button type="submit" size="sm" disabled={pending || !valid}>
              {next ? t("saveThen", { next: nextLabel ?? "" }) : ts("save")}
            </Button>
            <p className="w-full text-right text-[11px] text-muted-foreground">{next ? t("enterHint") : t("enterHintLast")}</p>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
