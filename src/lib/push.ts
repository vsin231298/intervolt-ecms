/**
 * Web Push: a notification (and the number on the app icon) on phones and computers where the app
 * is added to the home screen and notifications are switched on.
 * VAPID keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY, or are made once and kept in Settings.
 */
import * as webpush from "web-push";
import { prisma } from "@/lib/db";

const KEY = "push.vapid";
type Vapid = { publicKey: string; privateKey: string };
let cached: Vapid | null = null;

export async function vapidKeys(): Promise<Vapid> {
  if (cached) return cached;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return (cached = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY });
  const saved = await prisma.setting.findUnique({ where: { key: KEY } });
  if (saved) return (cached = saved.value as unknown as Vapid);
  const made = webpush.generateVAPIDKeys();
  // Two app processes starting together: keep whichever was saved first.
  await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: { publicKey: made.publicKey, privateKey: made.privateKey } }, update: {} });
  const final = await prisma.setting.findUniqueOrThrow({ where: { key: KEY } });
  return (cached = final.value as unknown as Vapid);
}

/** The number on the app icon: unread bell notifications (a new chat message is one of them). */
export function badgeCount(userId: string) {
  return prisma.notification.count({ where: { userId, readAt: null } });
}

export type PushNote = { title: string; body?: string | null; link?: string | null; tag?: string };

/** Send to every device of these users. Never throws: a push is a nice-to-have. */
export async function pushToUsers(userIds: string[], note: PushNote) {
  try {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    const subs = await prisma.pushSubscription.findMany({ where: { userId: { in: ids } } });
    if (!subs.length) return;
    const { publicKey, privateKey } = await vapidKeys();
    const subject = (process.env.APP_URL ?? "").startsWith("https://") ? process.env.APP_URL! : "mailto:noreply@localhost";
    const counts = new Map<string, number>();
    for (const id of new Set(subs.map((s) => s.userId))) counts.set(id, await badgeCount(id));
    await Promise.all(subs.map(async (s) => {
      const payload = JSON.stringify({ title: note.title, body: note.body ?? "", link: note.link ?? "/notifications", tag: note.tag, badge: counts.get(s.userId) ?? 0 });
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapidDetails: { subject, publicKey, privateKey }, TTL: 24 * 3600, urgency: "normal" });
        await prisma.pushSubscription.update({ where: { id: s.id }, data: { lastOkAt: new Date() } }).catch(() => undefined);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        // Gone / no longer valid: the phone switched notifications off or removed the app.
        if (code === 404 || code === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        else console.warn(`push to ${s.endpoint.slice(0, 40)}… failed: ${code ?? (e as Error).message}`);
      }
    }));
  } catch (e) {
    console.warn("push failed:", (e as Error).message);
  }
}

/**
 * Push after the surrounding transaction has had time to commit (notifications are created inside
 * transactions, and the badge count must include them).
 */
const pending = new Set<Promise<void>>();
export function pushSoon(userIds: string[], note: PushNote) {
  if (!userIds.length || process.env.NODE_ENV === "test" || process.env.VITEST) return;
  const p: Promise<void> = new Promise<void>((r) => setTimeout(r, 1500)).then(() => pushToUsers(userIds, note)).finally(() => pending.delete(p));
  pending.add(p);
}

/** For short-lived scripts (scheduled reminders): wait for queued pushes before exiting. */
export async function flushPushes() {
  while (pending.size) await Promise.all([...pending]);
}
