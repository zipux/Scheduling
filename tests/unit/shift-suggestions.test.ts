import { describe, expect, it } from "vitest";
import { shiftHours, span, suggestShifts, toTime, type SuggestInput } from "@/lib/shift-suggestions";

const SERVER = "pos-server";
const KITCHEN = "pos-kitchen";

const base = (over: Partial<SuggestInput> = {}): SuggestInput => ({
  positionIds: [SERVER, KITCHEN],
  availability: null,
  timeOff: false,
  locationId: "loc-1",
  lastWeek: [],
  templates: [
    { name: "Server lunch", start: "11:00", end: "15:00", positionId: SERVER, locationId: null, breakMinutes: 0 },
    { name: "Server dinner", start: "17:00", end: "23:00", positionId: SERVER, locationId: null, breakMinutes: 30 },
    { name: "Kitchen lunch", start: "10:00", end: "15:00", positionId: KITCHEN, locationId: null, breakMinutes: 0 },
    { name: "Bar close", start: "17:00", end: "01:00", positionId: "pos-bar", locationId: null, breakMinutes: 30 },
  ],
  coverageLastWeek: [],
  coverageNow: [],
  minPaidHours: 3,
  ...over,
});

describe("time helpers for suggestions", () => {
  it("an end at or before the start runs past midnight", () => {
    expect(span({ start: "17:00", end: "01:00" })).toEqual([1020, 1500]);
    expect(shiftHours({ start: "17:00", end: "01:00" })).toBe(8);
    expect(toTime(1500)).toBe("01:00");
  });
});

describe("suggestShifts", () => {
  it("offers saved shifts for the person's positions only, and puts last week's shift first", () => {
    const s = suggestShifts(base({ lastWeek: [{ start: "17:00", end: "23:00", positionId: SERVER, breakMinutes: 30 }] }));
    expect(s[0]).toMatchObject({ start: "17:00", end: "23:00", source: "lastWeek", templateName: "Server dinner", breakMinutes: 30 });
    expect(s.map((x) => x.templateName)).not.toContain("Bar close");
    // The template with the same hours is not offered twice.
    expect(s.filter((x) => x.start === "17:00" && x.end === "23:00")).toHaveLength(1);
  });

  it("partial availability: offers the shift cut to fit first, then the normal hours with a warning", () => {
    const s = suggestShifts(
      base({
        availability: { kind: "between", from: 11 * 60, to: 14 * 60 },
        lastWeek: [{ start: "11:00", end: "15:00", positionId: SERVER }],
      }),
    );
    expect(s[0]).toMatchObject({ start: "11:00", end: "14:00", positionId: SERVER, fitted: true, outsideMinutes: 0, source: "lastWeek" });
    expect(s[1]).toMatchObject({ start: "11:00", end: "15:00", positionId: SERVER, fitted: false, outsideMinutes: 60 });
    // Dinner doesn't touch 11–14 at all, so it isn't suggested.
    expect(s.some((x) => x.start === "17:00")).toBe(false);
  });

  it("doesn't suggest a cut shift shorter than the minimum paid hours", () => {
    const s = suggestShifts(base({ availability: { kind: "between", from: 13 * 60, to: 15 * 60 }, positionIds: [SERVER], minPaidHours: 3 }));
    expect(s.find((x) => x.fitted)).toBeUndefined();
    expect(s[0]).toMatchObject({ start: "11:00", end: "15:00", outsideMinutes: 120 });
  });

  it("falls back to all of their available hours when nothing else fits", () => {
    const s = suggestShifts(base({ templates: [], availability: { kind: "between", from: 8 * 60, to: 12 * 60 } }));
    expect(s).toEqual([expect.objectContaining({ start: "08:00", end: "12:00", source: "availability", positionId: SERVER })]);
  });

  it("an unavailable day or time off only repeats last week's shift, flagged", () => {
    const last = [{ start: "17:00", end: "23:00", positionId: SERVER }];
    expect(suggestShifts(base({ availability: { kind: "unavailable" } }))).toEqual([]);
    expect(suggestShifts(base({ timeOff: true, lastWeek: last }))).toEqual([
      expect.objectContaining({ start: "17:00", blocked: "timeOff", outsideMinutes: 360 }),
    ]);
  });

  it("moves a shift up when fewer people in that position are booked at those hours than last week", () => {
    const s = suggestShifts(
      base({
        positionIds: [SERVER],
        coverageLastWeek: [
          { start: "11:00", end: "15:00", positionId: SERVER },
          { start: "11:00", end: "15:00", positionId: SERVER },
          { start: "17:00", end: "23:00", positionId: SERVER },
        ],
        coverageNow: [
          { start: "11:30", end: "14:00", positionId: SERVER },
          { start: "17:00", end: "23:00", positionId: SERVER },
        ],
      }),
    );
    expect(s[0]).toMatchObject({ start: "11:00", end: "15:00", coverage: { was: 2, now: 1 } });
    expect(s.find((x) => x.start === "17:00")?.coverage).toBeNull();
  });

  it("skips templates for another location and uses the first position for templates without one", () => {
    const s = suggestShifts(
      base({
        positionIds: [KITCHEN],
        templates: [
          { name: "Other site", start: "09:00", end: "13:00", positionId: KITCHEN, locationId: "loc-2" },
          { name: "Prep", start: "07:00", end: "11:00", positionId: null, locationId: null },
        ],
      }),
    );
    expect(s).toEqual([expect.objectContaining({ templateName: "Prep", positionId: KITCHEN })]);
  });

  it("returns at most three", () => {
    expect(suggestShifts(base()).length).toBe(3);
  });
});
