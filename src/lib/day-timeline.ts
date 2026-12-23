/**
 * One day of the schedule laid out by the hour (the schedule's Day view).
 *
 * Pure and timezone-free, like shift-suggestions: times are local wall-clock "HH:MM"
 * on the shift's day, and positions along the day are minutes after its midnight.
 */
import { span } from "@/lib/shift-suggestions";

export interface TimelineShift {
  date: string;
  start: string;
  /** At or before `start` means the shift ends the next day. */
  end: string;
  membershipId: string | null;
  positionId: string | null;
}

export interface Placed<T> {
  shift: T;
  /** Minutes after the day's midnight; `from` is negative for a shift that began the day before. */
  from: number;
  to: number;
  /** Began the day before and runs into this one. */
  carried: boolean;
}

/** Hours shown when a week has nothing in it, and the fewest hours ever shown. */
const EMPTY: [number, number] = [9, 23];
const MIN_HOURS = 12;

/**
 * First and last hour to show, wide enough for every shift of the week, so the columns
 * stay put from one day to the next. The end may pass 24 (25 = 1 AM the next day).
 */
export function hourRange(shifts: { start: string; end: string }[]): [number, number] {
  if (!shifts.length) return EMPTY;
  const spans = shifts.map(span);
  let from = Math.floor(Math.min(...spans.map(([a]) => a)) / 60);
  let to = Math.ceil(Math.max(...spans.map(([, b]) => b)) / 60);
  to = Math.max(to, Math.min(24, from + MIN_HOURS));
  from = Math.min(from, Math.max(0, to - MIN_HOURS));
  return [from, to];
}

/** The day's shifts, plus any from the day before still running when the first hour shown starts. */
export function placeDay<T extends TimelineShift>(shifts: T[], date: string, dayBefore: T[], fromHour: number): Placed<T>[] {
  const own = shifts.filter((s) => s.date === date).map((shift) => ({ shift, from: span(shift)[0], to: span(shift)[1], carried: false }));
  const carried = dayBefore
    .map((shift) => ({ shift, from: span(shift)[0] - 1440, to: span(shift)[1] - 1440, carried: true }))
    .filter((p) => p.to > fromHour * 60);
  return [...carried, ...own].sort((a, b) => a.from - b.from || a.to - b.to);
}

/**
 * The fewest people on in a position at any moment of an hour, so a gap of a few
 * minutes at a changeover isn't hidden. Open shifts don't count: nobody is on them yet.
 */
export function fewestOn(placed: Placed<TimelineShift>[], positionId: string | null, hour: number): number {
  const [a, b] = [hour * 60, hour * 60 + 60];
  const on = placed.filter((p) => p.shift.membershipId && p.shift.positionId === positionId && p.from < b && p.to > a);
  // The number only changes when someone starts or finishes.
  const moments = [a, ...on.flatMap((p) => [p.from, p.to]).filter((m) => m > a && m < b)];
  return Math.min(...moments.map((m) => new Set(on.filter((p) => p.from <= m && p.to > m).map((p) => p.shift.membershipId)).size));
}

/** Puts overlapping shifts of one row on separate lines; returns each one's line and how many there are. */
export function stack<T>(placed: Placed<T>[]): { lines: number[]; count: number } {
  const ends: number[] = [];
  const lines = placed.map((p) => {
    const free = ends.findIndex((end) => end <= p.from);
    const line = free === -1 ? ends.length : free;
    ends[line] = p.to;
    return line;
  });
  return { lines, count: Math.max(1, ends.length) };
}
