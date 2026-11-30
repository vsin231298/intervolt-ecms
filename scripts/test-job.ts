/**
 * ONE test job to try the material flow and the Job Tracker on the live system. Safe to remove.
 *   docker compose exec app npx tsx scripts/test-job.ts          add it
 *   docker compose exec app npx tsx scripts/test-job.ts remove   delete it again
 *   docker compose exec app npx tsx scripts/test-job.ts passwords   new passwords for the test logins
 * Everything it makes is named "TEST", so nobody mistakes it for a real job.
 * It also makes a TEST electrician login (printed below) scheduled on the job, to try the field app.
 */
import { deflateSync } from "node:zlib";
import { prisma } from "../src/lib/db";
import type { Actor } from "../src/lib/actor";
import { addDays, today } from "../src/lib/dates";
import * as projects from "../src/services/projects";
import * as mat from "../src/services/materials";
import * as labour from "../src/services/labour";
import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import * as team from "../src/services/team";

const JOB = "TEST – Demo job (delete me)";
const WORKER = "TEST Electrician";
const TAG = "TEST demo";
/** Test logins: one electrician (whole field app) and one office (full office access = Admin role).
 *  Passwords are new and random every time you add, and the logins are switched off on remove. */
const TEST_EMAIL = "test.electrician@intervolt.test";
const OFFICE_EMAIL = "test.office@intervolt.test";
const pw = (p: string) => `${p}-${Array.from({ length: 6 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]).join("")}-${randomInt(10, 99)}`;
const TEST_PASSWORD = pw("Field");
const OFFICE_PASSWORD = pw("Office");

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
  const jobs = await prisma.project.findMany({ where: { name: JOB, stage: { not: "CLOSED" } }, select: { id: true, number: true } });
  const ids = jobs.map((j) => j.id);
  const mrs = await prisma.materialRequest.deleteMany({ where: { OR: [{ projectId: { in: ids } }, { jobName: { startsWith: "TEST" } }] } });
  await prisma.notification.deleteMany({ where: { OR: [{ projectId: { in: ids } }, { title: { contains: "TEST" } }] } });
  // Uploaded files can never be deleted (database guard). A test job with photos/documents is closed instead.
  const withDocs = new Set((await prisma.document.findMany({ where: { projectId: { in: ids } }, select: { projectId: true } })).map((d) => d.projectId));
  const closed: string[] = [];
  for (const j of jobs) {
    if (withDocs.has(j.id)) {
      for (const m of ["timeEntry", "clockEntry", "labourAssignment", "materialUsage"] as const) await (prisma[m] as unknown as { deleteMany: (a: object) => Promise<unknown> }).deleteMany({ where: { projectId: j.id } });
      await prisma.workOrderRequest.updateMany({ where: { projectId: j.id, doneAt: null, cancelledAt: null }, data: { cancelledAt: new Date() } });
      await prisma.project.update({ where: { id: j.id }, data: { stage: "CLOSED", closeReason: "CANCELLED", closedAt: new Date(), closeNote: "TEST data" } });
      closed.push(j.number);
    } else {
      await prisma.project.delete({ where: { id: j.id } });
    }
  }
  const w = await prisma.worker.findMany({ where: { name: WORKER }, select: { id: true } });
  await prisma.timeEntry.deleteMany({ where: { workerId: { in: w.map((x) => x.id) } } });
  await prisma.labourAssignment.deleteMany({ where: { workerId: { in: w.map((x) => x.id) } } });
  await prisma.worker.deleteMany({ where: { name: WORKER } });
  // Test logins are switched off (not deleted: the audit log keeps who did what).
  const testUsers = await prisma.user.findMany({ where: { email: { in: [TEST_EMAIL, OFFICE_EMAIL] } } });
  await prisma.announcement.deleteMany({ where: { authorId: { in: testUsers.map((u) => u.id) } } });
  await prisma.conversation.deleteMany({ where: { members: { some: { userId: { in: testUsers.map((u) => u.id) } } } } });
  for (const tu of testUsers) {
    await prisma.session.deleteMany({ where: { userId: tu.id } });
    await prisma.notification.deleteMany({ where: { userId: tu.id } });
    await prisma.user.update({ where: { id: tu.id }, data: { active: false } });
  }
  console.log(`Removed ${jobs.length} test job(s) ${jobs.map((j) => j.number).join(", ")} and ${mrs.count} material entries. Test logins switched off.${closed.length ? `\n  ${closed.join(", ")} had uploaded photos/files, which can't be deleted, so it was closed as Cancelled instead.` : ""}`);
}

async function add() {
  if (await prisma.project.findFirst({ where: { name: JOB, stage: { not: "CLOSED" } } })) throw new Error("The test job is already there. Run with 'remove' first.");
  const u = await prisma.user.findFirst({ where: { role: "ADMIN", active: true }, orderBy: { createdAt: "asc" } });
  if (!u) throw new Error("No admin user found.");
  const admin: Actor = { id: u.id, name: u.name, email: u.email, role: u.role };

  const p = await projects.createDirectJob(admin, { jobType: "SMALL_JOB", name: JOB, location: "123 Test St, Toronto", projectManagerId: admin.id } as never);
  await prisma.project.update({ where: { id: p.id }, data: { siteContactName: "TEST Customer", siteContactPhone: "416-555-0100" } });
  const login = async (name: string, email: string, role: "ELECTRICIAN" | "ADMIN", pw: string) => {
    const data = { name, role, active: true, passwordHash: await bcrypt.hash(pw, 10) };
    return prisma.user.upsert({ where: { email }, update: data, create: { ...data, email } });
  };
  const tu = await login(WORKER, TEST_EMAIL, "ELECTRICIAN", TEST_PASSWORD);
  const sparky: Actor = { id: tu.id, name: tu.name, email: tu.email, role: tu.role };
  const ou = await login("TEST Office", OFFICE_EMAIL, "ADMIN", OFFICE_PASSWORD);
  const office: Actor = { id: ou.id, name: ou.name, email: ou.email, role: ou.role };
  const w = await prisma.worker.create({ data: { name: WORKER, trade: "Electrician", regularRate: 0, overtimeRate: 0, userId: tu.id } });

  // Labour: 3 days worked + 1 scheduled tomorrow
  for (const [d, h, ot] of [[-3, 8, 0], [-2, 8, 2], [-1, 6.5, 0]] as const) {
    await prisma.timeEntry.create({ data: { workerId: w.id, projectId: p.id, date: addDays(today(), d), regularHours: h, overtimeHours: ot, regularRate: 0, overtimeRate: 0, cost: 0, description: "TEST hours", source: "MANUAL", approvedById: admin.id, approvedAt: new Date() } });
  }
  for (const d of [0, 1, 2]) await prisma.labourAssignment.create({ data: { workerId: w.id, projectId: p.id, date: addDays(today(), d), hours: 8, startTime: "07:30", endTime: "15:30", breakMin: 30, publishedAt: new Date(), notes: "TEST shift" } });

  // Material: one request all the way to Received (with packing slip), one pending
  const done = await mat.requestMaterial(sparky, p.id, [{ description: "14/2 NMD90", quantity: 2, unit: "box" }, { description: "Decora switch", quantity: 10, unit: "ea" }], { jobName: TAG, notes: "TEST request", neededBy: today() }, [pic("label.png", [230, 120, 40])]);
  await mat.setRequestStatus(admin, done.id, "PROCESSED", "TEST: pick up at supplier after 2");
  await mat.setRequestStatus(admin, done.id, "DELIVERED");
  await mat.receiveRequest(sparky, done.id, [pic("packing-slip.png", [60, 120, 200])], "TEST: all good");
  await mat.requestMaterial(sparky, p.id, [{ description: "Octagon box", quantity: 6, unit: "ea" }], { jobName: TAG, notes: "TEST pending request: try Mark processed", neededBy: addDays(today(), 1) });
  // Untagged request + untagged office delivery: try "Tag to job"
  await mat.requestMaterial(sparky, null, [{ description: "Wire nuts", quantity: 1, unit: "box" }], { jobName: `${TAG} (untagged request)`, notes: "TEST: tag me to the test job" });
  await mat.requestMaterial(admin, null, [], { jobName: `${TAG} (office delivery)`, source: "DELIVERY", notes: "TEST: 2 boxes arrived" }, [pic("delivery.png", [40, 160, 90])]);
  await mat.requestMaterial(sparky, p.id, [{ description: "LED pot light", quantity: 4, unit: "ea" }], { jobName: TAG, source: "PICKUP", notes: "TEST pickup" });

  // Work orders: one sent by the electrician (with a photo), one the office is asking them to fill
  await labour.completeWorkOrder(sparky, p.id, labour.signoffSchema.parse({ workSummary: "TEST: installed 4 pot lights in kitchen, rough-in for island", jobStatus: "RETURN_VISIT", materialsUsed: [{ item: "LED pot light", quantity: "4" }] }), null, []);
  await labour.requestWorkOrders(office, { userIds: [tu.id], projectId: p.id, date: addDays(today(), -1), note: "TEST: please fill yesterday's work order" });

  // Time off waiting for approval, and a chat between the two test logins
  await team.requestTimeOff(sparky, team.timeOffSchema.parse({ startDate: addDays(today(), 7), endDate: addDays(today(), 8), reason: "TEST: dentist + family" }));
  const conv = await team.startConversation(office, [sparky.id]);
  const convId = conv.id;
  await team.sendMessage(office, convId, "TEST: can you send me a photo of the panel?");
  await team.sendMessage(sparky, convId, "TEST: here it is", [pic("panel.png", [90, 90, 90])]);

  await team.sendAnnouncement(office, { title: "TEST: safety meeting Friday 7 AM", body: "TEST announcement. Only the test electrician gets this one.", audience: "PEOPLE", userIds: [sparky.id] });

  // Material used, change order, site update
  await prisma.materialUsage.create({ data: { projectId: p.id, description: "14/2 NMD90", quantity: 40, unit: "m", usedOn: addDays(today(), -1), note: "TEST", workerId: w.id, createdById: admin.id } });
  await prisma.changeOrder.create({ data: { projectId: p.id, number: `${p.number}-CO-001`, title: "TEST extra pot lights", description: "TEST", reason: "Client request", proposedAmount: 450, status: "SUBMITTED", submittedAt: new Date(), createdById: admin.id } });
  await prisma.fieldUpdate.create({ data: { projectId: p.id, authorId: sparky.id, message: "TEST site update: rough-in done in kitchen" } });

  console.log(`Added ${p.number} "${JOB}".
  Office login (full office access):  ${OFFICE_EMAIL}   password: ${OFFICE_PASSWORD}
  Electrician login (field app):      ${TEST_EMAIL}   password: ${TEST_PASSWORD}
  Passwords are new each time. Keep them private; the logins are switched off when you remove.
  Lost the passwords? docker compose exec app npx tsx scripts/test-job.ts passwords
  Remove everything later: docker compose exec app npx tsx scripts/test-job.ts remove`);
}

/** New passwords for the two test logins (and clear failed tries), without touching the test data. */
async function passwords() {
  for (const [email, pwd] of [[OFFICE_EMAIL, OFFICE_PASSWORD], [TEST_EMAIL, TEST_PASSWORD]] as const) {
    const u = await prisma.user.findUnique({ where: { email } });
    if (!u) { console.log(`${email} doesn't exist yet. Run the add command first.`); continue; }
    await prisma.user.update({ where: { id: u.id }, data: { active: true, passwordHash: await bcrypt.hash(pwd, 10) } });
    await prisma.loginAttempt.deleteMany({ where: { email, success: false } }).catch(() => undefined);
    console.log(`  ${email}   password: ${pwd}`);
  }
}

const mode = process.argv[2];
(mode === "remove" ? remove() : mode === "passwords" ? passwords() : add())
  .catch((e) => { console.error(e.message ?? e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
