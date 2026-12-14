import { describe, expect, it } from "vitest";
import { clock, clockRange, parseClock, shortClock, stepClock } from "@/lib/clock-format";
import { showRange, showTime } from "@/lib/time";

describe("showing times on the 12-hour clock", () => {
  it("noon, midnight and the end of the day", () => {
    expect(["00:00", "00:05", "12:00", "12:30", "23:59", "24:00"].map(clock)).toEqual(["12:00 AM", "12:05 AM", "12:00 PM", "12:30 PM", "11:59 PM", "12:00 AM"]);
  });
  it("planned times drop :00", () => {
    expect(["09:00", "17:30", "12:00", "00:00"].map(shortClock)).toEqual(["9 AM", "5:30 PM", "12 PM", "12 AM"]);
    expect(clockRange("17:00", "01:00")).toBe("5 PM–1 AM");
  });
  it("in a location's timezone", () => {
    const start = new Date("2026-10-06T21:00:00Z");
    expect(showTime(start, "America/Toronto")).toBe("5:00 PM");
    expect(showRange(start, new Date("2026-10-07T03:30:00Z"), "America/Toronto")).toBe("5 PM–11:30 PM");
  });
});

describe("reading typed times", () => {
  it.each([
    ["5p", "17:00"],
    ["5 PM", "17:00"],
    ["5:30 p.m.", "17:30"],
    ["530pm", "17:30"],
    ["12am", "00:00"],
    ["12 pm", "12:00"],
    ["9a", "09:00"],
    ["17:30", "17:30"],
    ["1730", "17:30"],
    ["09:00", "09:00"],
    ["00:15", "00:15"],
  ])("%s → %s, whatever the field held", (text, out) => {
    expect(parseClock(text, "AM")).toBe(out);
    expect(parseClock(text, "PM")).toBe(out);
    expect(parseClock(text)).toBe(out);
  });
  it("without AM or PM, stays in the half the field was in", () => {
    expect(parseClock("6", "PM")).toBe("18:00");
    expect(parseClock("6:15", "AM")).toBe("06:15");
    expect(parseClock("12", "AM")).toBe("00:00");
  });
  it("in an empty field, assumes ordinary working hours", () => {
    expect(["7", "11", "12", "5"].map((x) => parseClock(x))).toEqual(["07:00", "11:00", "12:00", "17:00"]);
  });
  it("refuses what isn't a time", () => {
    for (const x of ["", "abc", "25:00", "5:60", "13 pm", "0 am", "5:3", "24:00"]) expect(parseClock(x, "PM")).toBeNull();
  });
  it("everything it shows, it can read back", () => {
    for (let m = 0; m < 1440; m++) {
      const t = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      expect(parseClock(clock(t))).toBe(t);
      expect(parseClock(shortClock(t))).toBe(t);
    }
  });
  it("arrow keys move by a quarter hour, around midnight too", () => {
    expect([stepClock("17:00", 1), stepClock("17:07", 1), stepClock("17:07", -1), stepClock("23:45", 1), stepClock("00:00", -1)]).toEqual(["17:15", "17:15", "17:00", "00:00", "23:45"]);
  });
});
