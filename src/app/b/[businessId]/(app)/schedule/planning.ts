import { shiftHours, suggestShifts, toTime, type DayAvailability, type Suggestion } from "@/lib/shift-suggestions";
import type { BoardData, BoardShift } from "./types";

/** Hours as people say them: 3, 7.5, 2.25. */
export const fmtHours = (h: number) => String(Math.round(h * 100) / 100);

/** "11–14", "11:30–14" for the compact cell label. */
export function shortRange(from: number, to: number) {
  const f = (m: number) => {
    const h = Math.floor(m / 60) % 24;
    const mm = m % 60;
    return mm ? `${h}:${String(mm).padStart(2, "0")}` : String(h);
  };
  return `${f(from)}–${f(to)}`;
}

export type DayStatus = { kind: "free" } | { kind: "between"; from: string; to: string; label: string } | { kind: "unavailable" } | { kind: "timeOff" };

export function dayStatus(data: BoardData, memberId: string, date: string): DayStatus {
  const p = data.planning;
  if (!p) return { kind: "free" };
  if (p.timeOff[memberId]?.includes(date)) return { kind: "timeOff" };
  const a: DayAvailability | undefined = p.availability[memberId]?.[date];
  if (a?.kind === "unavailable") return { kind: "unavailable" };
  if (a?.kind === "between") return { kind: "between", from: toTime(a.from), to: a.to >= 1440 ? "24:00" : toTime(a.to), label: shortRange(a.from, a.to) };
  return { kind: "free" };
}

export const paidOf = (s: { start: string; end: string; breakMinutes: number }) => Math.max(0, shiftHours(s) - s.breakMinutes / 60);

/** Planned paid hours this week for one person, leaving out one shift (the one being edited). */
export function weekHours(data: BoardData, memberId: string, excludeId?: string) {
  return data.shifts.filter((s) => s.membershipId === memberId && s.id !== excludeId).reduce((n, s) => n + paidOf(s), 0);
}

export function defaultLocation(data: BoardData, memberId: string | null, shift?: BoardShift) {
  if (shift) return shift.locationId;
  if (data.scope.selected && data.scope.selected !== "all" && data.locations.some((l) => l.id === data.scope.selected)) return data.scope.selected;
  const member = memberId ? data.members.find((m) => m.id === memberId) : undefined;
  return data.locations.find((l) => member?.locationIds.includes(l.id))?.id ?? data.locations[0]?.id ?? "";
}

/** Suggested hours for one person on one day, at one location. */
export function suggestionsFor(data: BoardData, memberId: string, date: string, locationId: string, excludeId?: string): Suggestion[] {
  const p = data.planning;
  const member = data.members.find((m) => m.id === memberId);
  if (!p || !member) return [];
  const day = data.days.indexOf(date);
  const prev = p.lastWeek.filter((s) => s.day === day && s.locationId === locationId);
  const st = dayStatus(data, memberId, date);
  const a = p.availability[memberId]?.[date] ?? null;
  return suggestShifts({
    positionIds: member.positionIds,
    availability: a,
    timeOff: st.kind === "timeOff",
    locationId,
    lastWeek: prev.filter((s) => s.membershipId === memberId),
    templates: data.templates.map((t) => ({ name: t.name, start: t.start, end: t.end, positionId: t.positionId, locationId: t.locationId, breakMinutes: t.breakMinutes })),
    coverageLastWeek: prev,
    coverageNow: data.shifts.filter((s) => s.date === date && s.locationId === locationId && s.id !== excludeId && s.membershipId !== memberId),
    minPaidHours: p.minPaidHours,
  });
}

/** The next cell to open after "Save, then …": along the week, or down the list of people. */
export function nextCell(data: BoardData, memberId: string, date: string, dir: "day" | "person") {
  const people = data.members.map((m) => m.id);
  const pi = people.indexOf(memberId);
  const di = data.days.indexOf(date);
  if (pi < 0 || di < 0) return null;
  if (dir === "day") {
    if (di < data.days.length - 1) return { memberId, date: data.days[di + 1] };
    if (pi < people.length - 1) return { memberId: people[pi + 1], date: data.days[0] };
    return null;
  }
  if (pi < people.length - 1) return { memberId: people[pi + 1], date };
  if (di < data.days.length - 1) return { memberId: people[0], date: data.days[di + 1] };
  return null;
}
