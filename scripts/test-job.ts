/**
 * ONE test job to try the material flow and the Job Tracker on the live system. Safe to remove.
 *   docker compose exec app npx tsx scripts/test-job.ts          add it
 *   docker compose exec app npx tsx scripts/test-job.ts remove   delete it again
 * Everything it makes is named "TEST", so nobody mistakes it for a real job.
 */
import { deflateSync } from "node:zlib";
import { prisma } from "../src/lib/db";
import type { Actor } from "../src/lib/actor";
import { addDays, today } from "../src/lib/dates";
import * as projects from "../src/services/projects";
import * as mat from "../src/services/materials";

const JOB = "TEST – Demo job (delete me)";
const WORKER = "TEST Electrician";
const TAG = "TEST demo";

/** Small solid-colour PNG so the photos show something. */
function png(r: number, g: number, b: number, size = 96) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3).map((_, i) => [r, g, b][i % 3])]);
  const raw = Buffer.concat(Array.from({ length: size }, (_, y) => (y % 24 < 2 ? Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 255)]) : row)));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const pic = (name: string, rgb: [number, number, number]) => ({ name, type: "image/png", data: png(...rgb) });

async function remove() {
  const jobs = await prisma.project.findMany({ where: { name: JOB }, select: { id: true, number: true } });
  const ids = jobs.map((j) => j.id);
  const mrs = await prisma.materialRequest.deleteMany({ where: { OR: [{ projectId: { in: ids } }, { jobName: { startsWith: "TEST" } }] } });
  await prisma.document.deleteMany({ where: { projectId: { in: ids } } }).catch(() => undefined);
  await prisma.notification.deleteMany({ where: { OR: [{ projectId: { in: ids } }, { title: { contains: TAG } }] } });
  await prisma.project.deleteMany({ where: { id: { in: ids } } });
  const w = await prisma.worker.findMany({ where: { name: WORKER }, select: { id: true } });
  await prisma.timeEntry.deleteMany({ where: { workerId: { in: w.map((x) => x.id) } } });
  await prisma.labourAssignment.deleteMany({ where: { workerId: { in: w.map((x) => x.id) } } });
  await prisma.worker.deleteMany({ where: { name: WORKER } });
  console.log(`Removed ${jobs.length} test job(s) ${jobs.map((j) => j.number).join(", ")} and ${mrs.count} material entries.`);
}

async function add() {
  if (await prisma.project.findFirst({ where: { name: JOB } })) throw new Error("The test job is already there. Run with 'remove' first.");
  const u = await prisma.user.findFirst({ where: { role: "ADMIN", active: true }, orderBy: { createdAt: "asc" } });
  if (!u) throw new Error("No admin user found.");
  const admin: Actor = { id: u.id, name: u.name, email: u.email, role: u.role };

  const p = await projects.createDirectJob(admin, { jobType: "SMALL_JOB", name: JOB, location: "123 Test St, Toronto", projectManagerId: admin.id } as never);
  await prisma.project.update({ where: { id: p.id }, data: { siteContactName: "TEST Customer", siteContactPhone: "416-555-0100" } });
  const w = await prisma.worker.create({ data: { name: WORKER, trade: "Electrician", regularRate: 0, overtimeRate: 0 } });

  // Labour: 3 days worked + 1 scheduled tomorrow
  for (const [d, h, ot] of [[-3, 8, 0], [-2, 8, 2], [-1, 6.5, 0]] as const) {
    await prisma.timeEntry.create({ data: { workerId: w.id, projectId: p.id, date: addDays(today(), d), regularHours: h, overtimeHours: ot, regularRate: 0, overtimeRate: 0, cost: 0, description: "TEST hours", source: "MANUAL", approvedById: admin.id, approvedAt: new Date() } });
  }
  await prisma.labourAssignment.create({ data: { workerId: w.id, projectId: p.id, date: addDays(today(), 1), hours: 8, startTime: "07:30", publishedAt: new Date(), notes: "TEST shift" } });

  // Material: one request all the way to Received (with packing slip), one pending
  const done = await mat.requestMaterial(admin, p.id, [{ description: "14/2 NMD90", quantity: 2, unit: "box" }, { description: "Decora switch", quantity: 10, unit: "ea" }], { jobName: TAG, notes: "TEST request", neededBy: today() }, [pic("label.png", [230, 120, 40])]);
  await mat.setRequestStatus(admin, done.id, "PROCESSED", "TEST: pick up at supplier after 2");
  await mat.setRequestStatus(admin, done.id, "DELIVERED");
  await mat.receiveRequest(admin, done.id, [pic("packing-slip.png", [60, 120, 200])], "TEST: all good");
  await mat.requestMaterial(admin, p.id, [{ description: "Octagon box", quantity: 6, unit: "ea" }], { jobName: TAG, notes: "TEST pending request: try Mark processed", neededBy: addDays(today(), 1) });
  // Untagged request + untagged office delivery: try "Tag to job"
  await mat.requestMaterial(admin, null, [{ description: "Wire nuts", quantity: 1, unit: "box" }], { jobName: `${TAG} (untagged request)`, notes: "TEST: tag me to the test job" });
  await mat.requestMaterial(admin, null, [], { jobName: `${TAG} (office delivery)`, source: "DELIVERY", notes: "TEST: 2 boxes arrived" }, [pic("delivery.png", [40, 160, 90])]);
  await mat.requestMaterial(admin, p.id, [{ description: "LED pot light", quantity: 4, unit: "ea" }], { jobName: TAG, source: "PICKUP", notes: "TEST pickup" });

  // Material used, change order, site update
  await prisma.materialUsage.create({ data: { projectId: p.id, description: "14/2 NMD90", quantity: 40, unit: "m", usedOn: addDays(today(), -1), note: "TEST", workerId: w.id, createdById: admin.id } });
  await prisma.changeOrder.create({ data: { projectId: p.id, number: `${p.number}-CO-001`, title: "TEST extra pot lights", description: "TEST", reason: "Client request", proposedAmount: 450, status: "SUBMITTED", submittedAt: new Date(), createdById: admin.id } });
  await prisma.fieldUpdate.create({ data: { projectId: p.id, authorId: admin.id, message: "TEST site update: rough-in done in kitchen" } });

  console.log(`Added ${p.number} "${JOB}". Open Job Tracker and search "TEST". Remove later with: docker compose exec app npx tsx scripts/test-job.ts remove`);
}

(process.argv[2] === "remove" ? remove() : add())
  .catch((e) => { console.error(e.message ?? e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
