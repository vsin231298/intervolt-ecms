import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { badgeCount } from "@/lib/push";

/** Keeps "Online" in Messages up to date while the app is open (currentUser notes the time), and returns the app icon number. */
export async function POST() {
  const u = await currentUser();
  if (!u) return new NextResponse(null, { status: 401 });
  return NextResponse.json({ badge: await badgeCount(u.id) });
}
