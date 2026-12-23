import { beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/auth/context";
import { UserError } from "@/server/action";
import { createShift, deleteShift, loadPlanning, moveShift, publishWeek, shiftCandidates, undoScheduleChange, updateShift, type ShiftInput } from "@/server/services/schedule";
import { flushBusinessNotifications } from "@/server/services/schedule-notify";
import { flushOpenShiftNotifications } from "@/server/services/open-shifts";
import { myNotifications, setPreference } from "@/server/services/notifications";
import { claimShift } from "@/server/services/requests/trades";
import { flushAllDueNotifications } from "@/server/platform/notifications";
import { addMember, ctxFor, db, makeBusiness } from "../support/fixtures";

// Future weeks (Mondays), so nothing has started whenever the suite runs.
const WEEK = "2031-03-03";
const later = () => new Date(Date.now() + 11 * 60_000);

type Fx = Awaited<ReturnType<typeof makeBusiness>>;
let A: Fx;
let second: string;
let mgr: string;
let ann: string;
let ben: string;
let cat: string;
/** Works at the location, but not this position. */
let dan: string;

const input = (over: Partial<ShiftInput> = {}): ShiftInput => ({
  date: "2031-03-04",
  start: "17:00",
  end: "22:00",
  breakMinutes: 0,
  locationId: A.location.id,
  positionId: A.position.id,
  membershipId: null,
  notes: "",
  geofenceOverride: null,
  ...over,
});
const shift = (id: string) => db.shift.findUniqueOrThrow({ where: { id } });
const publish = async (weekStart = WEEK) => publishWeek(await ctxFor(mgr), { weekStart, locationIds: [A.location.id] });
/** Sends what's waiting, and returns who got an open-shift message. */
const sendOpen = async () => {
  await flushBusinessNotifications(A.business.id, later());
  return flushOpenShiftNotifications(A.business.id, later());
};

beforeAll(async () => {
  A = await makeBusiness("Open");
  second = (await db.location.create({ data: { businessId: A.business.id, name: "Second", timezone: "America/Toronto" } })).id;
  const add = async (role: string, name: string, server = true) => {
    const id = (await addMember(A.business.id, role, name)).membership.id;
    await db.membershipLocation.create({ data: { businessId: A.business.id, membershipId: id, locationId: A.location.id } });
    if (server) await db.membershipPosition.create({ data: { businessId: A.business.id, membershipId: id, positionId: A.position.id } });
    return id;
  };
  mgr = await add(A.roles.manager.id, "Mgr");
  ann = await add(A.roles.employee.id, "Ann");
  ben = await add(A.roles.employee.id, "Ben");
  cat = await add(A.roles.employee.id, "Cat");
  dan = await add(A.roles.employee.id, "Dan", false);
});

describe("off-site setting", () => {
  it("goes back to the location's own area when that is chosen again", async () => {
    const ctx = await ctxFor(mgr);
    const { id } = await createShift(ctx, input({ date: "2031-02-04", geofenceOverride: { mode: "off" } }));
    expect((await shift(id)).geofenceOverride).toEqual({ mode: "off" });
    await updateShift(ctx, id, input({ date: "2031-02-04", geofenceOverride: null }));
    expect((await shift(id)).geofenceOverride).toBeNull();
    // Moving a shift keeps the setting it has.
    await updateShift(ctx, id, input({ date: "2031-02-04", geofenceOverride: { mode: "off" } }));
    await moveShift(ctx, id, { date: "2031-02-05", membershipId: null });
    expect((await shift(id)).geofenceOverride).toEqual({ mode: "off" });
    await deleteShift(ctx, id);
  });
});

describe("undo for one shift", () => {
  it("brings back a deleted draft", async () => {
    const ctx = await ctxFor(mgr);
    const { id } = await createShift(ctx, input({ date: "2031-02-04", membershipId: ann }));
    await deleteShift(ctx, id);
    expect((await shift(id)).deletedAt).not.toBeNull();
    expect(await undoScheduleChange(ctx, { restoreIds: [id], removeIds: [] })).toEqual({ restored: 1, removed: 0 });
    expect(await shift(id)).toMatchObject({ deletedAt: null, status: "draft", membershipId: ann });
    await deleteShift(ctx, id);
  });

  it("puts a moved shift back, unless someone has changed it since", async () => {
    const ctx = await ctxFor(mgr);
    const was = input({ date: "2031-02-04", membershipId: ann });
    const { id } = await createShift(ctx, was);
    const moved = await moveShift(ctx, id, { date: "2031-02-06", membershipId: ben });
    await updateShift(ctx, id, was, moved.updatedAt);
    expect(await shift(id)).toMatchObject({ membershipId: ann, startsAt: new Date("2031-02-04T22:00:00Z") });

    const again = await moveShift(ctx, id, { date: "2031-02-06", membershipId: ben });
    await updateShift(ctx, id, input({ date: "2031-02-06", membershipId: cat }));
    await expect(updateShift(ctx, id, was, again.updatedAt)).rejects.toBeInstanceOf(UserError);
    expect((await shift(id)).membershipId).toBe(cat);
    await deleteShift(ctx, id);
  });
});

describe("who could work a shift", () => {
  it("lists people who do the position and are free, fewest hours first, then those with a warning", async () => {
    const ctx = await ctxFor(mgr);
    const week = { date: "2031-05-06" };
    // Ann has 8 h here; Ben has 5 h, at the other location; Cat said no to Wednesdays.
    await createShift(ctx, input({ ...week, start: "09:00", end: "17:00", membershipId: ann }));
    await createShift(await ctxFor(A.owner.id), input({ ...week, locationId: second, membershipId: ben }));
    await db.availabilityRule.create({
      data: { businessId: A.business.id, membershipId: cat, weekday: 3, kind: "unavailable", effectiveFrom: new Date("2031-05-01"), requestId: "req-open-1", status: "approved" },
    });
    const r = await shiftCandidates(ctx, input({ date: "2031-05-07" }));
    expect(r.shiftHours).toBe(5);
    expect(r.people.map((p) => [p.id, p.hours])).toEqual([[mgr, 0], [ben, 5], [ann, 8], [cat, 0]]);
    expect(r.people.at(-1)!.warnings.map((w) => w.type)).toEqual(["UNAVAILABLE"]);

    // Already working then, or off: not listed at all.
    await db.timeOffRequest.create({
      data: { businessId: A.business.id, membershipId: mgr, type: "vacation", startsAt: new Date("2031-05-06T04:00:00Z"), endsAt: new Date("2031-05-07T04:00:00Z"), status: "approved" },
    });
    const tue = await shiftCandidates(ctx, input({ date: "2031-05-06", start: "16:00" }));
    expect(tue.people.map((p) => p.id)).toEqual([cat]);
  });

  it("doesn't hold the shift being edited against the person who has it", async () => {
    const ctx = await ctxFor(mgr);
    const { id } = await createShift(ctx, input({ date: "2031-06-03", membershipId: ann }));
    const r = await shiftCandidates(ctx, { ...input({ date: "2031-06-03" }), id });
    expect(r.people.find((p) => p.id === ann)).toEqual({ id: ann, hours: 0, warnings: [] });
  });

  it("is for schedulers only", async () => {
    await expect(shiftCandidates(await ctxFor(ann), input())).rejects.toThrow(ForbiddenError);
  });

  it("the grid's weekly hours include locations that aren't on screen", async () => {
    const p = await loadPlanning(await ctxFor(mgr), "2031-05-05", [{ id: A.location.id, timezone: "America/Toronto" }], [ann, ben]);
    expect(p.hoursElsewhere).toEqual({ [ben]: 5 });
    // The same shift, with its times: the Day view must not show Ben as free then.
    expect(p.elsewhere).toEqual([expect.objectContaining({ membershipId: ben })]);
  });
});

describe("telling staff about open shifts", () => {
  it("publishing tells everyone who could take one, in one message, but not whoever published", async () => {
    const ctx = await ctxFor(mgr);
    await createShift(ctx, input());
    await createShift(ctx, input({ date: "2031-03-06" }));
    // Ben already works Thursday evening, so only Tuesday's is offered to Ben.
    await createShift(ctx, input({ date: "2031-03-06", membershipId: ben }));
    await publish();
    // Not in the bell until it's sent.
    expect((await myNotifications(await ctxFor(ann))).filter((n) => n.type === "shifts.open")).toEqual([]);

    const sent = await sendOpen();
    expect(new Set(sent.map((s) => s.membershipId))).toEqual(new Set([ann, ben, cat]));
    expect(sent.find((s) => s.membershipId === ann)).toMatchObject({
      title: "2 open shifts you can take",
      body: "Tue 4 Mar, 5 PM–10 PM, Server at Main; Thu 6 Mar, 5 PM–10 PM, Server at Main. Claim under Requests → Available shifts.",
    });
    expect(sent.find((s) => s.membershipId === ben)).toMatchObject({ title: "Open shift you can take" });
    expect((await myNotifications(await ctxFor(ann))).filter((n) => n.type === "shifts.open")).toHaveLength(1);
    expect(await sendOpen()).toEqual([]);
  });

  it("says nothing about a shift that was filled, claimed or deleted before the message went out", async () => {
    const ctx = await ctxFor(mgr);
    const week = "2031-03-10";
    const ids: string[] = [];
    for (const date of ["2031-03-11", "2031-03-12", "2031-03-13"]) ids.push((await createShift(ctx, input({ date }))).id);
    await publish(week);
    await moveShift(ctx, ids[0], { date: "2031-03-11", membershipId: ann });
    await db.business.update({ where: { id: A.business.id }, data: { pickupNeedsApproval: true } });
    await claimShift(await ctxFor(cat), ids[1]);
    await deleteShift(ctx, ids[2]);
    expect(await sendOpen()).toEqual([]);
    expect(await db.notification.count({ where: { businessId: A.business.id, type: "shifts.open", flushAfter: { not: null } } })).toBe(0);
  });

  it("taking someone off a published shift offers it to the others, not to them", async () => {
    const ctx = await ctxFor(mgr);
    const { id } = await createShift(ctx, input({ date: "2031-03-18", membershipId: ann }));
    await publish("2031-03-17");
    expect(await sendOpen()).toEqual([]);
    await moveShift(ctx, id, { date: "2031-03-18", membershipId: null });
    const sent = await sendOpen();
    expect(new Set(sent.map((s) => s.membershipId))).toEqual(new Set([ben, cat]));
    // A change to its notes isn't news.
    await updateShift(ctx, id, input({ date: "2031-03-18", notes: "Bring the keys" }));
    expect(await sendOpen()).toEqual([]);
  });

  it("never reaches people who can't take it, and emails only those who want the email", async () => {
    await setPreference(await ctxFor(ben), { type: "shifts.open", email: false });
    await createShift(await ctxFor(mgr), input({ date: "2031-03-25" }));
    await publish("2031-03-24");
    await flushAllDueNotifications(later());
    const rows = await db.notification.findMany({ where: { businessId: A.business.id, type: "shifts.open", payload: { path: ["weekStart"], equals: "2031-03-24" } } });
    const by = new Map(rows.map((r) => [r.membershipId, r]));
    expect(by.get(ann)?.emailedAt).not.toBeNull();
    expect(by.get(ben)).toMatchObject({ emailedAt: null, title: "Open shift you can take" });
    expect(by.has(dan)).toBe(false);
    expect(by.has(mgr)).toBe(false);
  });
});
