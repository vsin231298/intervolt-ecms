/** Phone notifications and the unread number on the app icon. */
import { describe, it, expect, beforeAll, vi } from "vitest";

const sent: { endpoint: string; payload: { title: string; badge: number; link: string } }[] = [];
vi.mock("web-push", () => {
  const sendNotification = vi.fn(async (sub: { endpoint: string }, payload: string) => {
    if (sub.endpoint.includes("gone")) throw Object.assign(new Error("Gone"), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
    return { statusCode: 201 };
  });
  const generateVAPIDKeys = () => ({ publicKey: "BPublicKeyForTests", privateKey: "privateKeyForTests" });
  return { default: { sendNotification, generateVAPIDKeys }, sendNotification, generateVAPIDKeys };
});

import { prisma } from "@/lib/db";
import { resetDb, makeUser } from "./helpers";
import { badgeCount, pushToUsers, vapidKeys } from "@/lib/push";
import { notifyUsers } from "@/lib/notify";
import type { Actor } from "@/lib/actor";

let vik: Actor, andy: Actor;
beforeAll(async () => {
  expect(process.env.DATABASE_URL).toContain("_test");
  await resetDb();
  vik = await makeUser("Vik Admin", "ADMIN");
  andy = await makeUser("Andy Morales", "ELECTRICIAN");
});

describe("app icon number and phone notifications", () => {
  it("makes the push keys once and keeps them", async () => {
    const a = await vapidKeys();
    expect(a.publicKey).toBe("BPublicKeyForTests");
    expect((await prisma.setting.findUnique({ where: { key: "push.vapid" } }))?.value).toMatchObject({ publicKey: a.publicKey });
  });

  it("sends to every device of the person, with their unread count, and forgets a device that's gone", async () => {
    await prisma.pushSubscription.createMany({ data: [
      { userId: andy.id, endpoint: "https://push.example/phone", p256dh: "p".repeat(20), auth: "aaaa" },
      { userId: andy.id, endpoint: "https://push.example/gone", p256dh: "p".repeat(20), auth: "aaaa" },
    ] });
    await prisma.$transaction((t) => notifyUsers(t, [andy.id], { type: "message", title: "Message from Vik", body: "Vik: are you on site?", link: "/messages/x" }));
    await prisma.$transaction((t) => notifyUsers(t, [andy.id], { type: "doc", title: "New document", link: "/my-documents" }));
    expect(await badgeCount(andy.id)).toBe(2);
    await pushToUsers([andy.id], { title: "Message from Vik", body: "Vik: are you on site?", link: "/messages/x" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ endpoint: "https://push.example/phone", payload: { title: "Message from Vik", badge: 2, link: "/messages/x" } });
    expect(await prisma.pushSubscription.count({ where: { userId: andy.id } })).toBe(1);
  });

  it("reading notifications brings the number down", async () => {
    await prisma.notification.updateMany({ where: { userId: andy.id }, data: { readAt: new Date() } });
    expect(await badgeCount(andy.id)).toBe(0);
  });

  it("people without a device get nothing sent", async () => {
    sent.length = 0;
    await pushToUsers([vik.id], { title: "Hi" });
    expect(sent).toHaveLength(0);
  });
});
