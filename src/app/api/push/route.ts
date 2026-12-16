import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pushToUsers, vapidKeys } from "@/lib/push";

/** The public key a phone needs to sign up for notifications. */
export async function GET() {
  const u = await currentUser();
  if (!u) return new NextResponse(null, { status: 401 });
  const [{ publicKey }, devices] = await Promise.all([vapidKeys(), prisma.pushSubscription.count({ where: { userId: u.id } })]);
  return NextResponse.json({ publicKey, devices });
}

const subSchema = z.object({
  endpoint: z.string().url().max(2000).refine((s) => s.startsWith("https://"), "Must be https"),
  keys: z.object({ p256dh: z.string().min(10).max(500), auth: z.string().min(4).max(200) }),
  test: z.boolean().optional(),
});

/** This phone / computer wants notifications for the signed-in person. */
export async function POST(req: Request) {
  const u = await currentUser();
  if (!u) return new NextResponse(null, { status: 401 });
  const parsed = subSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad subscription" }, { status: 400 });
  const { endpoint, keys, test } = parsed.data;
  const userAgent = req.headers.get("user-agent")?.slice(0, 300) ?? null;
  // A device belongs to whoever signed in on it last.
  await prisma.pushSubscription.upsert({ where: { endpoint }, create: { userId: u.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent }, update: { userId: u.id, p256dh: keys.p256dh, auth: keys.auth, userAgent } });
  if (test) await pushToUsers([u.id], { title: "Notifications are on", body: "You'll get a notification here when someone messages you or something needs you.", link: "/notifications", tag: "push-test" });
  return new NextResponse(null, { status: 204 });
}

/** Stop notifications on this device. */
export async function DELETE(req: Request) {
  const u = await currentUser();
  if (!u) return new NextResponse(null, { status: 401 });
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (body?.endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId: u.id } });
  return new NextResponse(null, { status: 204 });
}
