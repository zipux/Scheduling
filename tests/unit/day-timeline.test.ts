import { describe, expect, it } from "vitest";
import { fewestOn, hourRange, placeDay, stack, type TimelineShift } from "@/lib/day-timeline";

const MON = "2026-10-05";
const TUE = "2026-10-06";
const shift = (membershipId: string | null, start: string, end: string, positionId: string | null = "server", date = MON): TimelineShift => ({ membershipId, start, end, positionId, date });
const on = (shifts: TimelineShift[], hour: number, position: string | null = "server") => fewestOn(placeDay(shifts, MON, [], 0), position, hour);

describe("hourRange", () => {
  it("covers every shift of the week, past midnight when one ends the next day", () => {
    expect(hourRange([shift("a", "09:00", "17:00"), shift("b", "17:30", "01:15")])).toEqual([9, 26]);
  });
  it("shows a normal day when there is nothing yet", () => {
    expect(hourRange([])).toEqual([9, 23]);
  });
  it("is never squeezed into a few hours", () => {
    expect(hourRange([shift("a", "09:00", "11:00")])).toEqual([9, 21]);
    expect(hourRange([shift("a", "18:00", "23:00")])).toEqual([12, 24]);
    expect(hourRange([shift("a", "00:00", "04:00")])).toEqual([0, 12]);
  });
});

describe("fewestOn", () => {
  it("counts people in that position, hour by hour", () => {
    const day = [shift("a", "10:00", "17:00"), shift("b", "11:00", "19:00"), shift("c", "11:00", "19:00", "kitchen")];
    expect([9, 10, 11, 16, 17, 18, 19].map((h) => on(day, h))).toEqual([0, 1, 2, 2, 1, 1, 0]);
    expect(on(day, 12, "kitchen")).toBe(1);
  });
  it("shows a gap at a changeover, and none when one starts as the other ends", () => {
    expect(on([shift("a", "10:00", "17:15"), shift("b", "17:30", "23:00")], 17)).toBe(0);
    expect(on([shift("a", "10:00", "17:30"), shift("b", "17:30", "23:00")], 17)).toBe(1);
  });
  it("leaves out open shifts, other days, and a second shift for the same person", () => {
    expect(on([shift(null, "10:00", "17:00")], 12)).toBe(0);
    expect(on([shift("a", "10:00", "17:00", "server", TUE)], 12)).toBe(0);
    expect(on([shift("a", "10:00", "17:00"), shift("a", "11:00", "15:00")], 12)).toBe(1);
  });
  it("counts shifts with no position on their own", () => {
    expect(on([shift("a", "10:00", "17:00", null)], 12, null)).toBe(1);
  });
});

describe("placeDay", () => {
  it("carries in a shift still running from the day before, only when it reaches the hours shown", () => {
    const night = shift("n", "22:00", "06:00");
    const tuesday = [shift("a", "05:00", "13:00", "server", TUE)];
    const placed = placeDay(tuesday, TUE, [night], 5);
    expect(placed.map((p) => [p.shift.membershipId, p.from, p.to, p.carried])).toEqual([
      ["n", -120, 360, true],
      ["a", 300, 780, false],
    ]);
    expect(fewestOn(placed, "server", 5)).toBe(2);
    expect(placeDay(tuesday, TUE, [night], 9)).toHaveLength(1);
  });
});

describe("stack", () => {
  it("keeps back-to-back shifts on one line and overlapping ones apart", () => {
    const lines = (...s: TimelineShift[]) => stack(placeDay(s, MON, [], 0));
    expect(lines(shift("a", "09:00", "12:00"), shift("a", "12:00", "17:00"))).toEqual({ lines: [0, 0], count: 1 });
    expect(lines(shift("a", "09:00", "13:00"), shift("a", "12:00", "17:00"))).toEqual({ lines: [0, 1], count: 2 });
    expect(lines()).toEqual({ lines: [], count: 1 });
  });
});
