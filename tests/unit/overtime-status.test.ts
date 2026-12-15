import { describe, expect, it } from "vitest";
import { overtimeStatus } from "@/app/b/[businessId]/(app)/schedule/planning";

describe("weekly hours beside each name", () => {
  it("flags people close to overtime, and over it", () => {
    expect(overtimeStatus(32, 44)).toEqual({ kind: "ok" });
    expect(overtimeStatus(40, 44)).toEqual({ kind: "close", by: 4 });
    expect(overtimeStatus(44, 44)).toEqual({ kind: "close", by: 0 });
    expect(overtimeStatus(46.5, 44)).toEqual({ kind: "over", by: 2.5 });
  });
  it("says nothing when the business has no weekly overtime rule", () => {
    expect(overtimeStatus(70, null)).toEqual({ kind: "ok" });
  });
});
