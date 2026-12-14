import { beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/db";
import { inviteWorker, passwordLink } from "../src/services/admin";
import { hashInviteToken } from "../src/lib/inviteLinks";
import { makeUser, resetDb } from "./helpers";

describe("invite an employee to the field app", () => {
  beforeEach(resetDb);

  it("creates a login, links it and makes an inactive employee active", async () => {
    const admin = await makeUser("Boss", "ADMIN");
    const w = await prisma.worker.create({ data: { name: "Walter Carreiro", trade: "Past employee (imported)", regularRate: 0, overtimeRate: 0, active: false } });
    const { user, token } = await inviteWorker(admin, { workerId: w.id, email: "Walter@Intervolt.ca", phone: "416-555-0101", role: "ELECTRICIAN" });
    expect(user.email).toBe("walter@intervolt.ca");
    // no password until they pick one from the link
    expect(await bcrypt.compare("anything", user.passwordHash)).toBe(false);
    const link = await prisma.inviteLink.findUniqueOrThrow({ where: { tokenHash: hashInviteToken(token) } });
    expect(link).toMatchObject({ userId: user.id, usedAt: null });
    expect(link.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    const after = await prisma.worker.findUniqueOrThrow({ where: { id: w.id } });
    expect(after).toMatchObject({ userId: user.id, active: true, phone: "416-555-0101" });
    await expect(inviteWorker(admin, { workerId: w.id, email: "x@intervolt.ca", role: "ELECTRICIAN" })).rejects.toThrow(/already has a login/);
  });

  it("only admins can invite, and emails stay unique", async () => {
    const admin = await makeUser("Boss", "ADMIN");
    const pm = await makeUser("PM", "PROJECT_MANAGER");
    const w = await prisma.worker.create({ data: { name: "Dave", trade: "Journeyperson", regularRate: 0, overtimeRate: 0 } });
    await expect(inviteWorker(pm, { workerId: w.id, email: "dave@intervolt.ca", role: "ELECTRICIAN" })).rejects.toThrow();
    const taken = await prisma.user.findFirstOrThrow({ where: { id: admin.id } });
    await expect(inviteWorker(admin, { workerId: w.id, email: taken.email, role: "ELECTRICIAN" })).rejects.toThrow(/already has that email/);
  });

  it("a new link replaces the old unused one", async () => {
    const admin = await makeUser("Boss", "ADMIN");
    const w = await prisma.worker.create({ data: { name: "Jim", trade: "J", regularRate: 0, overtimeRate: 0 } });
    const first = await inviteWorker(admin, { workerId: w.id, email: "jim@intervolt.ca", role: "ELECTRICIAN" });
    const second = await passwordLink(admin, first.user.id);
    expect(await prisma.inviteLink.findUnique({ where: { tokenHash: hashInviteToken(first.token) } })).toBeNull();
    expect(await prisma.inviteLink.findUnique({ where: { tokenHash: hashInviteToken(second.token) } })).not.toBeNull();
  });
});

describe("delete a person but keep history", () => {
  beforeEach(resetDb);

  it("frees the email, keeps their hours under an inactive profile", async () => {
    const { deletePerson } = await import("../src/services/admin");
    const admin = await makeUser("Boss", "ADMIN");
    const p = await prisma.project.create({ data: { number: "WO-T-1", name: "Test job" } });
    const w = await prisma.worker.create({ data: { name: "Dave", trade: "J", regularRate: 0, overtimeRate: 0 } });
    const { user } = await inviteWorker(admin, { workerId: w.id, email: "dave@intervolt.ca", role: "ELECTRICIAN" });
    await prisma.auditLog.create({ data: { userId: user.id, action: "clock.in", entityType: "Worker", entityId: w.id, summary: "x" } });
    await prisma.timeEntry.create({ data: { workerId: w.id, projectId: p.id, date: new Date("2026-12-01"), regularHours: 8, regularRate: 0, overtimeRate: 0, cost: 0 } });
    await expect(deletePerson(admin, { userId: user.id, confirm: "Dav" })).rejects.toThrow(/to confirm/);
    const r = await deletePerson(admin, { userId: user.id, confirm: "dave" });
    expect(r.keptProfile).toBe(true);
    expect(await prisma.timeEntry.count({ where: { workerId: w.id } })).toBe(1);
    expect(await prisma.worker.findUniqueOrThrow({ where: { id: w.id } })).toMatchObject({ userId: null, active: false });
    expect(await prisma.user.findFirst({ where: { email: "dave@intervolt.ca" } })).toBeNull();
    // the email can be used again
    const w2 = await prisma.worker.create({ data: { name: "Dave Smith", trade: "J", regularRate: 0, overtimeRate: 0 } });
    await inviteWorker(admin, { workerId: w2.id, email: "dave@intervolt.ca", role: "ELECTRICIAN" });
  });

  it("removes a login and an employee profile with no history completely", async () => {
    const { deletePerson } = await import("../src/services/admin");
    const admin = await makeUser("Boss", "ADMIN");
    const w = await prisma.worker.create({ data: { name: "Test Guy", trade: "J", regularRate: 0, overtimeRate: 0 } });
    const { user } = await inviteWorker(admin, { workerId: w.id, email: "t@intervolt.ca", role: "ELECTRICIAN" });
    await deletePerson(admin, { userId: user.id, confirm: "Test Guy" });
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
    expect(await prisma.worker.findUnique({ where: { id: w.id } })).toBeNull();
    await expect(deletePerson(admin, { userId: admin.id, confirm: "Boss" })).rejects.toThrow(/yourself/);
  });
});
