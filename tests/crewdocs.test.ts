import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/db";
import { readVersionForDownload, setCrewShare, uploadDocument } from "../src/services/documents";
import { file, makeUser, resetDb } from "./helpers";

describe("crew only sees shared documents", () => {
  beforeEach(resetDb);

  it("a field user can open a job document only once the office shares it", async () => {
    const pm = await makeUser("PM", "PROJECT_MANAGER");
    const crew = await makeUser("Raj", "ELECTRICIAN");
    const p = await prisma.project.create({ data: { number: "WO-T-1", name: "Block F" } });
    const w = await prisma.worker.create({ data: { name: "Raj", trade: "J", regularRate: 0, overtimeRate: 0, userId: crew.id } });
    await prisma.labourAssignment.create({ data: { projectId: p.id, workerId: w.id, date: new Date("2026-12-15"), hours: 8 } as never });
    const v = await uploadDocument(pm, { projectId: p.id, module: "GENERAL", category: "Drawings", title: "E-101" }, file("e101.pdf"));
    const { versionId } = v;
    await expect(readVersionForDownload(crew, versionId)).rejects.toThrow();
    const doc = await prisma.document.findFirstOrThrow();
    expect(doc.sharedWithCrew).toBe(false);
    await expect(setCrewShare(crew, doc.id, true)).rejects.toThrow();
    await setCrewShare(pm, doc.id, true);
    expect((await readVersionForDownload(crew, versionId)).version.id).toBe(versionId);
    // the office still sees everything
    await setCrewShare(pm, doc.id, false);
    expect((await readVersionForDownload(pm, versionId)).version.id).toBe(versionId);
  });
});
