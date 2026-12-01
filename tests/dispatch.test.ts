/** Dispatch board: move a shift to another person/day. */
import { describe, it, expect, beforeAll } from "vitest";
import { prisma } from "@/lib/db";
import { addDays, today } from "@/lib/dates";
import { resetDb, makeUser } from "./helpers";
import * as projects from "@/services/projects";
import * as labour from "@/services/labour";
import type { Actor } from "@/lib/actor";

let pm: Actor, jordan: Actor, andy: Actor, jobId: string, wJ: string, wA: string;

beforeAll(async () => {
  expect(process.env.DATABASE_URL).toContain("_test");
  await resetDb();
  pm = await makeUser("Pat Manager", "PROJECT_MANAGER");
  jordan = await makeUser("Jordan Silva", "ELECTRICIAN");
  andy = await makeUser("Andy Morales", "ELECTRICIAN");
  wJ = (await labour.saveWorker(pm, null, labour.workerSchema.parse({ name: "Jordan Silva", trade: "Journeyperson", userId: jordan.id, active: true }))).id;
  wA = (await labour.saveWorker(pm, null, labour.workerSchema.parse({ name: "Andy Morales", trade: "Apprentice", userId: andy.id, active: true }))).id;
  jobId = (await projects.createDirectJob(pm, { jobType: "SMALL_JOB", name: "Riverside Condo", location: "100 River St", contractValue: 20000, clientPoNumber: "PO-1", projectManagerId: pm.id })).id;
});

describe("dispatch board", () => {
  it("moves a published shift and tells both electricians", async () => {
    await labour.scheduleWorkers(pm, jobId, { workerIds: [wJ], fromDate: today(), toDate: today(), includeWeekends: true, startTime: "07:00", endTime: "15:30", breakMin: 30, publish: true });
    const a = await prisma.labourAssignment.findFirstOrThrow({ where: { workerId: wJ } });
    const r = await labour.moveShift(pm, a.id, wA, addDays(today(), 1));
    expect(r.warnings).toEqual([]);
    const moved = await prisma.labourAssignment.findUniqueOrThrow({ where: { id: a.id } });
    expect(moved.workerId).toBe(wA);
    expect(moved.startTime).toBe("07:00");
    expect(await prisma.notification.count({ where: { userId: jordan.id, body: { contains: "Removed" } } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: andy.id, body: { contains: "Added" } } })).toBe(1);
  });

  it("blocks a double booking on the same job and warns on time off", async () => {
    await labour.scheduleWorkers(pm, jobId, { workerIds: [wJ], fromDate: addDays(today(), 1), toDate: addDays(today(), 1), includeWeekends: true, publish: false });
    const a = await prisma.labourAssignment.findFirstOrThrow({ where: { workerId: wJ, date: addDays(today(), 1) } });
    await expect(labour.moveShift(pm, a.id, wA, addDays(today(), 1))).rejects.toThrow(/already on this job/);
    await prisma.timeOff.create({ data: { workerId: wA, startDate: addDays(today(), 2), endDate: addDays(today(), 2), status: "APPROVED", requestedById: pm.id } });
    const r = await labour.moveShift(pm, a.id, wA, addDays(today(), 2));
    expect(r.warnings.join(" ")).toMatch(/time off/);
  });

  it("electricians cannot move shifts", async () => {
    const a = await prisma.labourAssignment.findFirstOrThrow();
    await expect(labour.moveShift(jordan, a.id, wJ, today())).rejects.toThrow();
  });
});
