import { beforeAll, describe, expect, it } from "vitest";
import { UserError } from "@/server/action";
import { createShift, deleteShift, publishWeek, shiftConflict, shiftVersion, updateShift, type ShiftInput } from "@/server/services/schedule";
import { addMember, ctxFor, db, makeBusiness } from "../support/fixtures";

// A future week (Monday), so nothing has started whenever the suite runs.
const WEEK = "2031-04-07";

type Fx = Awaited<ReturnType<typeof makeBusiness>>;
let A: Fx;
let mgr: string;
let ann: string;

const input = (over: Partial<ShiftInput> = {}): ShiftInput => ({
  date: "2031-04-08",
  start: "17:00",
  end: "22:00",
  breakMinutes: 0,
  locationId: A.location.id,
  positionId: A.position.id,
  membershipId: ann,
  notes: "",
  geofenceOverride: null,
  ...over,
});
const versionOf = async (id: string) => shiftVersion(await db.shift.findUniqueOrThrow({ where: { id } }));

beforeAll(async () => {
  A = await makeBusiness("Conflict");
  mgr = (await addMember(A.business.id, A.roles.manager.id, "Mgr")).membership.id;
  ann = (await addMember(A.business.id, A.roles.employee.id, "Ann")).membership.id;
  for (const id of [mgr, ann]) await db.membershipLocation.create({ data: { businessId: A.business.id, membershipId: id, locationId: A.location.id } });
});

describe("a shift changed by someone else after the scheduler opened it", () => {
  it("publishing it or a new claim round isn't a change; an edit or a delete is", async () => {
    const ctx = await ctxFor(mgr);
    const { id } = await createShift(ctx, input());
    const seen = await versionOf(id);
    expect(await shiftConflict(ctx, id, seen)).toBeNull();

    // Both move updatedAt without changing anything the scheduler sees.
    await publishWeek(ctx, { weekStart: WEEK, locationIds: [A.location.id] });
    await db.shift.update({ where: { id }, data: { claimGeneration: { increment: 1 } } });
    expect(await shiftConflict(ctx, id, seen)).toBeNull();

    await updateShift(ctx, id, input({ start: "18:00", notes: "Bring the keys" }));
    expect(await shiftConflict(ctx, id, seen)).toMatchObject({
      deleted: false,
      now: { date: "2031-04-08", start: "18:00", end: "22:00", member: "Ann", position: "Server", location: "Main" },
    });
    expect(await shiftConflict(ctx, id, await versionOf(id))).toBeNull();

    await deleteShift(ctx, id);
    expect(await shiftConflict(ctx, id, seen)).toEqual({ deleted: true });
  });

  it("says nothing about another business's shift", async () => {
    const other = await makeBusiness("Elsewhere");
    await expect(shiftConflict(await ctxFor(mgr), other.shift.id, "x")).rejects.toBeInstanceOf(UserError);
  });

  it("is for schedulers only", async () => {
    const { id } = await createShift(await ctxFor(mgr), input({ date: "2031-04-09" }));
    await expect(shiftConflict(await ctxFor(ann), id, await versionOf(id))).rejects.toThrow();
  });
});
