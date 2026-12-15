import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("../src/lib/messaging", () => ({
  emailReady: () => true,
  sendEmail: async (to: string, subject: string, text: string) => { sent.push({ to, subject, text }); return { sent: true }; },
}));

import { prisma } from "../src/lib/db";
import { emailUnreadNotifications } from "../src/services/emailReminders";
import { runScheduledJobs } from "../src/services/automation";
import { makeUser, resetDb } from "./helpers";

describe("email reminders", () => {
  beforeEach(async () => { await resetDb(); sent.length = 0; });

  it("emails unread crew notifications once, after the delay, one email per person", async () => {
    const crew = await makeUser("Dmytro Hnatyshyn", "ELECTRICIAN");
    const office = await makeUser("Olivia", "PROJECT_MANAGER");
    const old = new Date(Date.now() - 60 * 60_000);
    await prisma.notification.createMany({ data: [
      { userId: crew.id, type: "workorder.request", title: "Work order needed: Block F", link: "/field/request/x", createdAt: old },
      { userId: crew.id, type: "schedule.changed", title: "Schedule changed", createdAt: old },
      { userId: crew.id, type: "schedule.changed", title: "Too new", createdAt: new Date() },
      { userId: crew.id, type: "material.status", title: "Material ready", createdAt: old },
      { userId: crew.id, type: "x", title: "Already read", createdAt: old, readAt: new Date() },
      { userId: office.id, type: "x", title: "Office item", createdAt: old },
    ] });
    expect(await emailUnreadNotifications()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("2 reminders from Intervolt Electric");
    expect(sent[0].text).toContain("Work order needed: Block F");
    expect(sent[0].text).not.toContain("Too new");
    expect(sent[0].text).not.toContain("Already read");
    expect(sent[0].text).not.toContain("Material ready"); // not an email type by default
    // never twice
    expect(await emailUnreadNotifications()).toBe(0);
  });

  it("stops at the daily limit", async () => {
    const crew = await makeUser("Raj", "ELECTRICIAN");
    const old = () => new Date(Date.now() - 60 * 60_000);
    for (let i = 0; i < 3; i++) {
      await prisma.notification.create({ data: { userId: crew.id, type: "workorder.request", title: `WO ${i}`, createdAt: old() } });
      await emailUnreadNotifications(new Date(Date.now() + i * 1000));
    }
    expect(sent).toHaveLength(2);
  });

  it("reminds daily about a missing work order", async () => {
    const crew = await makeUser("Raj", "ELECTRICIAN");
    const p = await prisma.project.create({ data: { number: "WO-T-1", name: "Block F" } });
    await prisma.workOrderRequest.create({ data: { projectId: p.id, userId: crew.id, date: new Date("2026-12-14"), requestedById: crew.id, createdAt: new Date(Date.now() - 24 * 3_600_000) } });
    const counts = await runScheduledJobs();
    expect(counts.workOrderMissing).toBe(1);
    expect((await runScheduledJobs()).workOrderMissing ?? 0).toBe(0);
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: crew.id } });
    expect(n.title).toBe("Reminder: work order still needed for Block F");
  });
});
