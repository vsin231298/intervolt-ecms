/** Job tracker: search by name / WO # / address and the job life line. */
import { describe, it, expect, beforeAll } from "vitest";
import { resetDb, makeUser } from "./helpers";
import * as projects from "@/services/projects";
import * as mat from "@/services/materials";
import * as tracker from "@/services/tracker";
import type { Actor } from "@/lib/actor";
process.env.STORAGE_LOCAL_DIR = "./storage-test";

let pm: Actor, office: Actor, sparky: Actor, jobId: string, number: string;

beforeAll(async () => {
  expect(process.env.DATABASE_URL).toContain("_test");
  await resetDb();
  pm = await makeUser("Pat Manager", "PROJECT_MANAGER");
  office = await makeUser("Nina Office", "OFFICE_ADMIN");
  sparky = await makeUser("Jordan Silva", "ELECTRICIAN");
  const p = await projects.createDirectJob(pm, { jobType: "SMALL_JOB", name: "Riverside Condo", location: "100 River St", contractValue: 20000, clientPoNumber: "PO-1", projectManagerId: pm.id });
  jobId = p.id; number = p.number;
});

describe("job tracker", () => {
  it("finds jobs by name, WO # and address; electricians can't use it", async () => {
    expect((await tracker.searchJobs(office, "river")).map((r) => r.id)).toEqual([jobId]);
    expect((await tracker.searchJobs(office, number)).map((r) => r.id)).toEqual([jobId]);
    expect((await tracker.searchJobs(office, "100 river")).length).toBe(1);
    expect(await tracker.searchJobs(office, "nothing-like-this")).toHaveLength(0);
    await expect(tracker.searchJobs(sparky, "river")).rejects.toThrow();
  });

  it("life line shows office deliveries tagged to the job", async () => {
    const d = await mat.requestMaterial(office, null, [{ description: "Panel", quantity: 1, unit: "ea" }], { jobName: "Riverside", source: "DELIVERY" });
    await mat.tagRequestJob(office, d.id, jobId);
    const l = await tracker.jobLifeline(office, jobId);
    expect(l.mat.officeDeliveries).toBe(1);
    expect(l.timeline.some((e) => e.kind === "delivery" && e.detail?.includes("Panel"))).toBe(true);
    expect(l.timeline.at(-1)?.title).toMatch(/Job created/);
    await expect(tracker.jobLifeline(sparky, jobId)).rejects.toThrow();
  });
});
