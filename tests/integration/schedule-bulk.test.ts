import { beforeAll, describe, expect, it } from "vitest";
import { UserError } from "@/server/action";
import {
  clearWeek,
  copyWeek,
  createShift,
  createShifts,
  loadPlanning,
  publishWeek,
  undoScheduleChange,
  type ShiftInput,
} from "@/server/services/schedule";
import { flushBusinessNotifications } from "@/server/services/schedule-notify";
import { addMember, ctxFor, db, makeBusiness } from "../support/fixtures";

// Future weeks (Mondays), so "not started yet" holds whenever the suite runs.
const SOURCE = "2031-03-03";
const TARGET = "2031-03-17";
const later = () => new Date(Date.now() + 11 * 60_000);

type Fx = Awaited<ReturnType<typeof makeBusiness>>;
let A: Fx;
let B: Fx;
let mgr: string;
let ann: string;
let ben: string;

const input = (over: Partial<ShiftInput> = {}): ShiftInput => ({
  date: "2031-03-04",
  start: "11:00",
  end: "15:00",
  breakMinutes: 0,
  locationId: A.location.id,
  positionId: A.position.id,
  membershipId: ann,
  notes: "",
  geofenceOverride: null,
  ...over,
});

const live = (where: object) => db.shift.findMany({ where: { businessId: A.business.id, deletedAt: null, ...where }, orderBy: { startsAt: "asc" } });
const inWeek = (monday: string) => ({ startsAt: { gte: new Date(`${monday}T00:00:00Z`), lt: new Date(new Date(`${monday}T00:00:00Z`).getTime() + 8 * 86400_000) } });

beforeAll(async () => {
  A = await makeBusiness("Bulk");
  B = await makeBusiness("BulkOther");
  mgr = (await addMember(A.business.id, A.roles.manager.id, "Mgr")).membership.id;
  ann = (await addMember(A.business.id, A.roles.employee.id, "Ann")).membership.id;
  ben = (await addMember(A.business.id, A.roles.employee.id, "Ben")).membership.id;
  for (const id of [mgr, ann, ben]) {
    await db.membershipLocation.create({ data: { businessId: A.business.id, membershipId: id, locationId: A.location.id } });
  }
});

describe("same hours on several days", () => {
  it("creates one draft per day", async () => {
    const ctx = await ctxFor(mgr);
    const r = await createShifts(ctx, { shifts: ["2031-03-04", "2031-03-05", "2031-03-06"].map((date) => input({ date })) });
    expect(r.created).toBe(3);
    const rows = await live({ id: { in: r.ids } });
    expect(rows.every((s) => s.status === "draft" && s.membershipId === ann)).toBe(true);
    await db.shift.deleteMany({ where: { id: { in: r.ids } } });
  });

  it("creates nothing when one of the days is invalid", async () => {
    const ctx = await ctxFor(mgr);
    const before = (await live({})).length;
    await expect(createShifts(ctx, { shifts: [input(), input({ date: "2031-03-05", locationId: B.location.id })] })).rejects.toThrow();
    expect((await live({})).length).toBe(before);
  });
});

describe("copy from any week", () => {
  beforeAll(async () => {
    const ctx = await ctxFor(mgr);
    await createShift(ctx, input({ date: "2031-03-04", membershipId: ann }));
    await createShift(ctx, input({ date: "2031-03-04", start: "17:00", end: "22:00", membershipId: ann }));
    await createShift(ctx, input({ date: "2031-03-05", membershipId: ben }));
  });

  it("counts first without changing anything", async () => {
    const ctx = await ctxFor(mgr);
    const dry = await copyWeek(ctx, { weekStart: TARGET, fromWeekStart: SOURCE, locationIds: [A.location.id], mode: "fill", dryRun: true });
    expect(dry).toMatchObject({ created: 3, cleared: 0 });
    expect(await live(inWeek(TARGET))).toHaveLength(0);
  });

  it("fill mode keeps the week's shifts and skips people already working that day", async () => {
    const ctx = await ctxFor(mgr);
    // Ben already works Wednesday the 19th.
    const kept = await createShift(ctx, input({ date: "2031-03-19", start: "08:00", end: "12:00", membershipId: ben }));
    const r = await copyWeek(ctx, { weekStart: TARGET, fromWeekStart: SOURCE, locationIds: [A.location.id], mode: "fill", dryRun: false });
    expect(r.created).toBe(2); // both of Ann's Tuesday shifts; Ben's Wednesday skipped
    const rows = await live(inWeek(TARGET));
    expect(rows.map((s) => s.id)).toContain(kept.id);
    expect(rows.filter((s) => s.membershipId === ann)).toHaveLength(2);
    expect(rows.filter((s) => s.membershipId === ben)).toHaveLength(1);
    expect(rows.find((s) => s.membershipId === ann)!.startsAt.toISOString()).toBe("2031-03-18T15:00:00.000Z"); // 11:00 EDT

    // Undo removes exactly what the copy added.
    await undoScheduleChange(ctx, { restoreIds: r.clearedIds, removeIds: r.createdIds });
    expect((await live(inWeek(TARGET))).map((s) => s.id)).toEqual([kept.id]);
  });

  it("replace mode clears the week first, and undo puts it back", async () => {
    const ctx = await ctxFor(mgr);
    const before = (await live(inWeek(TARGET))).map((s) => s.id);
    expect(before).toHaveLength(1);
    const dry = await copyWeek(ctx, { weekStart: TARGET, fromWeekStart: SOURCE, locationIds: [A.location.id], mode: "replace", dryRun: true });
    expect(dry).toMatchObject({ created: 3, cleared: 1 });
    const r = await copyWeek(ctx, { weekStart: TARGET, fromWeekStart: SOURCE, locationIds: [A.location.id], mode: "replace", dryRun: false });
    expect(r).toMatchObject({ created: 3, cleared: 1, clearedIds: before });
    expect((await live(inWeek(TARGET))).map((s) => s.id).sort()).toEqual([...r.createdIds].sort());

    const u = await undoScheduleChange(ctx, { restoreIds: r.clearedIds, removeIds: r.createdIds });
    expect(u).toEqual({ restored: 1, removed: 3 });
    expect((await live(inWeek(TARGET))).map((s) => s.id)).toEqual(before);
  });

  it("refuses to copy a week onto itself", async () => {
    const ctx = await ctxFor(mgr);
    await expect(copyWeek(ctx, { weekStart: TARGET, fromWeekStart: "2031-03-20", locationIds: [A.location.id], mode: "fill", dryRun: false })).rejects.toBeInstanceOf(UserError);
  });

  it("employees can't copy", async () => {
    const ctx = await ctxFor(ann);
    await expect(copyWeek(ctx, { weekStart: TARGET, fromWeekStart: SOURCE, locationIds: [A.location.id], mode: "fill", dryRun: true })).rejects.toThrow();
  });
});

describe("clear week", () => {
  it("removes shifts that haven't started, and an undo before the batch flushes sends nothing", async () => {
    const ctx = await ctxFor(mgr);
    const week = "2031-04-07";
    await createShifts(ctx, { shifts: ["2031-04-08", "2031-04-09"].map((date) => input({ date })) });
    await publishWeek(ctx, { weekStart: week, locationIds: [A.location.id] });
    await flushBusinessNotifications(A.business.id, later());

    const r = await clearWeek(ctx, { weekStart: week, locationIds: [A.location.id] });
    expect(r.cleared).toBe(2);
    expect(await live(inWeek(week))).toHaveLength(0);
    const audit = await db.auditLog.findFirst({ where: { businessId: A.business.id, action: "SCHEDULE_CLEARED" } });
    expect(audit).not.toBeNull();

    const u = await undoScheduleChange(ctx, { restoreIds: r.ids, removeIds: [] });
    expect(u.restored).toBe(2);
    expect(await live(inWeek(week))).toHaveLength(2);
    expect(await flushBusinessNotifications(A.business.id, later())).toEqual([]);
  });

  it("tells staff when published shifts are cleared and not undone", async () => {
    const ctx = await ctxFor(mgr);
    const week = "2031-04-07";
    await clearWeek(ctx, { weekStart: week, locationIds: [A.location.id] });
    const sent = await flushBusinessNotifications(A.business.id, later());
    expect(sent.map((s) => s.membershipId)).toEqual([ann]);
  });

  it("undo can't touch another business's shifts", async () => {
    const ctx = await ctxFor(mgr);
    const theirs = await db.shift.findFirstOrThrow({ where: { businessId: B.business.id } });
    await db.shift.update({ where: { id: theirs.id }, data: { deletedAt: new Date() } });
    expect(await undoScheduleChange(ctx, { restoreIds: [theirs.id], removeIds: [theirs.id] })).toEqual({ restored: 0, removed: 0 });
    expect((await db.shift.findUniqueOrThrow({ where: { id: theirs.id } })).deletedAt).not.toBeNull();
  });
});

describe("planning data for suggestions", () => {
  it("returns availability, time off and last week's shifts by weekday", async () => {
    const ctx = await ctxFor(mgr);
    const reqId = "req-bulk-1";
    // Ann: Mondays 11:00–14:00 only (weekday 1); Ben: unavailable Sundays (weekday 0).
    await db.availabilityRule.createMany({
      data: [
        { businessId: A.business.id, membershipId: ann, weekday: 1, kind: "between", startMinutes: 660, endMinutes: 840, effectiveFrom: new Date("2031-01-01"), requestId: reqId, status: "approved" },
        { businessId: A.business.id, membershipId: ben, weekday: 0, kind: "unavailable", effectiveFrom: new Date("2031-01-01"), requestId: "req-bulk-2", status: "approved" },
      ],
    });
    await db.timeOffRequest.create({
      data: { businessId: A.business.id, membershipId: ben, type: "vacation", startsAt: new Date("2031-03-12T04:00:00Z"), endsAt: new Date("2031-03-13T04:00:00Z"), status: "approved" },
    });
    const p = await loadPlanning(ctx, "2031-03-10", [{ id: A.location.id, timezone: "America/Toronto" }], [ann, ben]);
    expect(p.availability[ann]["2031-03-10"]).toEqual({ kind: "between", from: 660, to: 840 });
    expect(p.availability[ann]["2031-03-11"]).toBeUndefined();
    expect(p.availability[ben]["2031-03-16"]).toEqual({ kind: "unavailable" });
    expect(p.timeOff[ben]).toEqual(["2031-03-12"]);
    // Last week (3–9 March): Ann's two Tuesday shifts and Ben's Wednesday.
    expect(p.lastWeek.filter((s) => s.membershipId === ann)).toEqual([
      expect.objectContaining({ day: 1, start: "11:00", end: "15:00" }),
      expect.objectContaining({ day: 1, start: "17:00", end: "22:00" }),
    ]);
    expect(p.lastWeek.find((s) => s.membershipId === ben)).toMatchObject({ day: 2 });
  });
});
