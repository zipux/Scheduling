/**
 * Suggested hours for one person on one day (the schedule's quick-add popover).
 *
 * Candidates, strongest first:
 *  1. What the person worked on the same weekday last week.
 *  2. The business's saved shifts (templates) that fit their positions and location.
 *
 * Each candidate is checked against that day's availability. One that runs outside it
 * is offered twice: cut to fit (only when the cut is at least the minimum paid hours,
 * since a shorter shift is paid as the minimum anyway), and at its normal hours with
 * a warning. A candidate moves up when fewer people in that position are booked at
 * those hours than on the same weekday last week.
 *
 * Pure and timezone-free: every time is local wall-clock "HH:MM" on the shift's day.
 */

export type DayAvailability =
  | { kind: "all_day" }
  /** Minutes after local midnight; `to` may be 1440 (end of day). */
  | { kind: "between"; from: number; to: number }
  | { kind: "unavailable" };

/** What the schedule board knows about a week for suggesting hours (managers only). */
export interface WeekPlanning {
  /** memberId → date → availability; absent = no rule (free all day). */
  availability: Record<string, Record<string, DayAvailability>>;
  /** memberId → dates touched by approved time off. */
  timeOff: Record<string, string[]>;
  /** Last week's shifts; `day` is 0 (Monday) … 6. */
  lastWeek: { membershipId: string | null; day: number; start: string; end: string; positionId: string | null; locationId: string; breakMinutes: number }[];
  /** memberId → planned paid hours this week at locations that aren't on screen. */
  hoursElsewhere: Record<string, number>;
  /** This week's shifts at locations that aren't on screen, so nobody there is shown as free. */
  elsewhere: { membershipId: string; date: string; start: string; end: string }[];
  minPaidHours: number | null;
  weeklyThresholdHours: number | null;
}

export interface SlotShift {
  start: string;
  /** At or before `start` means the shift ends the next day. */
  end: string;
  positionId: string | null;
  breakMinutes?: number;
}

export interface SuggestTemplate extends SlotShift {
  name: string;
  locationId: string | null;
}

export interface SuggestInput {
  /** The person's positions, most usual first. */
  positionIds: string[];
  availability: DayAvailability | null;
  timeOff: boolean;
  /** The location the shift will be at; templates for other locations are skipped. */
  locationId: string | null;
  /** This person's shifts on the same weekday last week. */
  lastWeek: SlotShift[];
  templates: SuggestTemplate[];
  /** Everyone's shifts on the same weekday last week, at this location. */
  coverageLastWeek: SlotShift[];
  /** Everyone else's shifts on this day, at this location. */
  coverageNow: SlotShift[];
  minPaidHours: number | null;
  limit?: number;
}

export interface Suggestion {
  start: string;
  end: string;
  positionId: string | null;
  breakMinutes: number;
  source: "lastWeek" | "template" | "availability";
  templateName: string | null;
  /** Cut to fit the day's availability. */
  fitted: boolean;
  /** Minutes outside availability (the whole shift when the day is blocked). */
  outsideMinutes: number;
  blocked: "unavailable" | "timeOff" | null;
  /** Set when fewer people in this position are booked at these hours than last week. */
  coverage: { was: number; now: number } | null;
}

export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function toTime(m: number): string {
  const x = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
}

/** [start, end) in minutes after the shift day's local midnight; end > start. */
export function span(s: { start: string; end: string }): [number, number] {
  const a = toMinutes(s.start);
  let b = toMinutes(s.end);
  if (b <= a) b += 1440;
  return [a, b];
}

/** Scheduled length in hours, before any break. */
export function shiftHours(s: { start: string; end: string }): number {
  const [a, b] = span(s);
  return (b - a) / 60;
}

const overlaps = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1];

function bookedAt(list: SlotShift[], positionId: string, at: [number, number]) {
  return list.filter((s) => s.positionId === positionId && overlaps(span(s), at)).length;
}

/** Without a minimum-pay rule, don't suggest a cut shift shorter than this. */
const DEFAULT_MIN_FITTED_HOURS = 2;

export function suggestShifts(input: SuggestInput): Suggestion[] {
  const blocked = input.timeOff ? "timeOff" : input.availability?.kind === "unavailable" ? "unavailable" : null;
  const win: [number, number] | null = input.availability?.kind === "between" ? [input.availability.from, input.availability.to] : null;
  const minFitted = (input.minPaidHours ?? DEFAULT_MIN_FITTED_HOURS) * 60;
  const out: { s: Suggestion; score: number }[] = [];
  const seen = new Set<string>();

  const push = (s: Omit<Suggestion, "coverage">, base: number) => {
    const key = `${s.start}|${s.end}|${s.positionId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const at = span(s);
    let coverage: Suggestion["coverage"] = null;
    if (s.positionId) {
      const was = bookedAt(input.coverageLastWeek, s.positionId, at);
      const now = bookedAt(input.coverageNow, s.positionId, at);
      if (now < was) coverage = { was, now };
    }
    const score = base + (coverage ? 2 : 0) + (s.fitted ? 0.5 : 0) - (s.outsideMinutes > 0 ? 0.25 : 0);
    out.push({ s: { ...s, coverage }, score });
  };

  const offer = (c: SlotShift, source: Suggestion["source"], templateName: string | null, base: number) => {
    const [a, b] = span(c);
    const brk = c.breakMinutes ?? 0;
    const same = { positionId: c.positionId, source, templateName };
    if (blocked) {
      // A blocked day only gets the habit from last week, flagged; templates would be noise.
      if (source === "lastWeek") push({ ...same, start: c.start, end: c.end, breakMinutes: brk, fitted: false, outsideMinutes: b - a, blocked }, base);
      return;
    }
    if (!win || (a >= win[0] && b <= win[1])) {
      push({ ...same, start: c.start, end: c.end, breakMinutes: brk, fitted: false, outsideMinutes: 0, blocked: null }, base);
      return;
    }
    const fa = Math.max(a, win[0]);
    const fb = Math.min(b, win[1]);
    if (fb - fa >= minFitted) {
      // Keep the planned break unless it would be half the shorter shift or more.
      push({ ...same, start: toTime(fa), end: toTime(fb), breakMinutes: brk * 2 < fb - fa ? brk : 0, fitted: true, outsideMinutes: 0, blocked: null }, base);
    }
    if (fb - fa > 0 || source === "lastWeek") {
      const outside = Math.max(0, Math.min(b, win[0]) - a) + Math.max(0, b - Math.max(a, win[1]));
      push({ ...same, start: c.start, end: c.end, breakMinutes: brk, fitted: false, outsideMinutes: outside, blocked: null }, base);
    }
  };

  const templateFor = (s: SlotShift) => input.templates.find((t) => t.start === s.start && t.end === s.end && (t.positionId ?? s.positionId) === s.positionId);
  for (const s of input.lastWeek) offer(s, "lastWeek", templateFor(s)?.name ?? null, 3);
  for (const t of input.templates) {
    if (t.locationId && input.locationId && t.locationId !== input.locationId) continue;
    if (t.positionId && !input.positionIds.includes(t.positionId)) continue;
    offer({ ...t, positionId: t.positionId ?? input.positionIds[0] ?? null }, "template", t.name, 0);
  }
  if (!out.length && win && !blocked) {
    push({ start: toTime(win[0]), end: toTime(win[1]), positionId: input.positionIds[0] ?? null, breakMinutes: 0, source: "availability", templateName: null, fitted: false, outsideMinutes: 0, blocked: null }, 0);
  }
  // Array.prototype.sort is stable, so equal scores keep the order they were offered in.
  return out
    .sort((x, y) => y.score - x.score)
    .slice(0, input.limit ?? 3)
    .map((x) => x.s);
}
