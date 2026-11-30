import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";

/** Keeps "Online" in Messages up to date while the app is open (currentUser notes the time). */
export async function POST() {
  const u = await currentUser();
  return new NextResponse(null, { status: u ? 204 : 401 });
}
