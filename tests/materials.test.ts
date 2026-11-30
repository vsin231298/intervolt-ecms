/** Field material requests (Pending → Processed → Delivered → Received) and daily material used. */
import { describe, it, expect, beforeAll } from "vitest";
import { prisma } from "@/lib/db";
import { addDays, today } from "@/lib/dates";
import { resetDb, makeUser } from "./helpers";
import * as projects from "@/services/projects";
import * as labour from "@/services/labour";
import * as mat from "@/services/materials";
import type { Actor } from "@/lib/actor";
process.env.STORAGE_LOCAL_DIR = "./storage-test";

let pm: Actor, office: Actor, jordan: Actor, andy: Actor, jobId: string;
const photo = (name: string) => ({ name, type: "image/jpeg", data: Buffer.from("jpeg-" + name) });

beforeAll(async () => {
  expect(process.env.DATABASE_URL).toContain("_test");
  await resetDb();
  pm = await makeUser("Pat Manager", "PROJECT_MANAGER");
  office = await makeUser("Nina Office", "OFFICE_ADMIN");
  jordan = await makeUser("Jordan Silva", "ELECTRICIAN");
  andy = await makeUser("Andy Morales", "ELECTRICIAN");
  await labour.saveWorker(pm, null, labour.workerSchema.parse({ name: "Jordan Silva", trade: "Journeyperson", userId: jordan.id, active: true }));
  const p = await projects.createDirectJob(pm, { jobType: "SMALL_JOB", name: "Riverside Condo", location: "100 River St", contractValue: 20000, clientPoNumber: "PO-1", projectManagerId: pm.id });
  jobId = p.id;
  const w = await prisma.worker.findFirstOrThrow({ where: { userId: jordan.id } });
  await labour.scheduleWorkers(pm, jobId, { workerIds: [w.id], fromDate: today(), toDate: today(), includeWeekends: true, publish: true });
});

describe("material requests", () => {
  it("electrician requests; office processes and delivers; guy receives with packing slip", async () => {
    expect(() => mat.parseItems(["14/2 NMD90", ""], ["", ""], ["", ""])).toThrow(/Enter a quantity|more than 0/);
    const items = mat.parseItems(["14/2 NMD90", "Decora switch", ""], ["2", "10", ""], ["box", "", ""]);
    expect(items).toEqual([{ description: "14/2 NMD90", quantity: 2, unit: "box" }, { description: "Decora switch", quantity: 10, unit: "ea" }]);
    await expect(mat.requestMaterial(andy, jobId, items, {})).rejects.toThrow(); // not on this job
    const mr = await mat.requestMaterial(jordan, jobId, items, { neededBy: addDays(today(), 1), notes: "before 9" }, [photo("label.jpg")]);
    expect(mr.status).toBe("REQUESTED");
    expect(await prisma.notification.count({ where: { userId: office.id, type: "material.request" } })).toBe(1);
    expect((await mat.officeCounts(office)).pending).toBe(1);
    expect((await mat.officeRequests(office, "pending"))[0].photos).toHaveLength(1);
    await expect(mat.officeRequests(jordan, "pending")).rejects.toThrow();
    await expect(mat.setRequestStatus(jordan, mr.id, "PROCESSED")).rejects.toThrow();

    await mat.setRequestStatus(office, mr.id, "PROCESSED", "Pick up at Nedco after 2");
    let mine = await mat.myRequests(jordan);
    expect(mat.FIELD_STATUS[mine[0].status]).toBe("Processed");
    expect(mine[0].officeNote).toBe("Pick up at Nedco after 2");
    await expect(mat.cancelRequest(jordan, mr.id)).rejects.toThrow(/Only Pending/);
    await mat.setRequestStatus(pm, mr.id, "DELIVERED");
    await expect(mat.setRequestStatus(pm, mr.id, "PROCESSED")).rejects.toThrow(/Already delivered/);
    expect(await prisma.notification.count({ where: { userId: jordan.id, type: "material.status" } })).toBe(2);

    await mat.receiveRequest(jordan, mr.id, [photo("slip.jpg")], "1 box short");
    mine = await mat.myRequests(jordan);
    expect(mine[0].status).toBe("RECEIVED");
    expect(mine[0].slips).toHaveLength(1);
    const rec = await mat.officeRequests(office, "received");
    expect(rec[0].receivedNote).toBe("1 box short");
    expect(await prisma.notification.count({ where: { userId: office.id, type: "material.received" } })).toBe(1);
    await expect(mat.receiveRequest(jordan, mr.id, [])).rejects.toThrow(/Already received/);
  });

  it("electrician types the job name; office tags it to a WO; pickups log straight as received", async () => {
    await expect(mat.requestMaterial(andy, null, [{ description: "Tape", quantity: 1, unit: "ea" }], {})).rejects.toThrow(/job name/);
    const mr = await mat.requestMaterial(andy, null, [{ description: "Tape", quantity: 2, unit: "ea" }], { jobName: "Smith reno" }, [photo("p.jpg")]);
    expect(mr.projectId).toBeNull();
    expect(mr.number).toMatch(/^MR-\d{4}$/);
    expect((await mat.officeRequests(office, "pending", { untagged: true })).map((r) => r.jobName)).toContain("Smith reno");
    const f = await prisma.materialRequestFile.findFirstOrThrow({ where: { materialRequestId: mr.id } });
    expect((await mat.readMaterialFile(andy, f.id)).data.length).toBeGreaterThan(0);
    await expect(mat.readMaterialFile(jordan, f.id)).rejects.toThrow();
    await expect(mat.tagRequestJob(andy, mr.id, jobId)).rejects.toThrow();
    await mat.tagRequestJob(office, mr.id, jobId);
    expect((await mat.officeRequests(office, "pending", { projectId: jobId })).some((r) => r.id === mr.id)).toBe(true);

    const pk = await mat.requestMaterial(andy, null, [{ description: "Octagon box", quantity: 4, unit: "ea" }], { jobName: "Smith reno", source: "PICKUP" });
    expect(pk.status).toBe("RECEIVED");
    expect(pk.source).toBe("PICKUP");
    expect((await mat.officeRequests(office, "received")).some((r) => r.id === pk.id)).toBe(true);
  });

  it("office logs a delivery at the office with a picture, then tags it", async () => {
    await expect(mat.requestMaterial(jordan, null, [], { jobName: "X", source: "DELIVERY" }, [photo("d.jpg")])).rejects.toThrow();
    await expect(mat.requestMaterial(office, null, [], { jobName: "Smith reno", source: "DELIVERY" })).rejects.toThrow(/picture/);
    const d = await mat.requestMaterial(office, null, [], { jobName: "Smith reno", source: "DELIVERY" }, [photo("box.jpg")]);
    expect(d.status).toBe("RECEIVED");
    expect((await mat.officeCounts(office)).arrivals).toBe(1);
    const list = await mat.officeRequests(office, "arrivals");
    expect(list.map((r) => r.id)).toEqual([d.id]);
    expect(list[0].slips).toHaveLength(1);
    expect((await mat.officeRequests(office, "received")).some((r) => r.id === d.id)).toBe(false);
    expect(await prisma.notification.count({ where: { userId: pm.id, type: "material.delivery" } })).toBe(1);
    await mat.tagRequestJob(pm, d.id, jobId);
    expect((await mat.officeCounts(office)).arrivals).toBe(0);
  });

  it("electrician can cancel their own pending request", async () => {
    const mr = await mat.requestMaterial(jordan, jobId, [{ description: "Wire nuts", quantity: 1, unit: "box" }], {});
    await mat.cancelRequest(jordan, mr.id);
    expect((await prisma.materialRequest.findUniqueOrThrow({ where: { id: mr.id } })).status).toBe("CANCELLED");
  });
});

describe("daily material used", () => {
  it("electrician sends today's list; office sees totals by job", async () => {
    expect(await mat.sentUsageToday(jordan.id, jobId)).toBe(false);
    await mat.logDailyUsage(jordan, jobId, today(), mat.parseItems(["14/2 NMD90", "Octagon box"], ["60", "6"], ["m", ""]));
    await mat.logDailyUsage(jordan, jobId, today(), mat.parseItems(["14/2 nmd90"], ["15"], ["M"]));
    expect(await mat.sentUsageToday(jordan.id, jobId)).toBe(true);
    await expect(mat.logDailyUsage(andy, jobId, today(), [{ description: "x", quantity: 1, unit: "ea" }])).rejects.toThrow();
    await expect(mat.logDailyUsage(jordan, jobId, addDays(today(), -30), [{ description: "x", quantity: 1, unit: "ea" }])).rejects.toThrow(/last two weeks/);
    const r = await mat.usageReport(office, addDays(today(), -1), today());
    expect(r.rows).toHaveLength(3);
    expect(r.totals.find((t) => t.description === "14/2 NMD90")!.qty).toBe(75);
    expect(r.rows[0].worker?.name).toBe("Jordan Silva");
    expect(await mat.itemSuggestions(jobId)).toContain("Decora switch");
  });
});
