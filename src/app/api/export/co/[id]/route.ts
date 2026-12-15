import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { fileResponse } from "@/lib/exporting";
import { coLetter } from "@/lib/coLetter";
import { letterheadPdf } from "@/lib/letterhead";

// Change order on the office letterhead.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!can(user.role, "change.edit") && !can(user.role, "financials.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const co = await prisma.changeOrder.findUnique({ where: { id }, include: { project: { include: { client: true } }, lines: { orderBy: { id: "asc" } } } });
  if (!co) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const l = coLetter(co);
  const pdf = await letterheadPdf({ ...l, date: new Date(`${l.date}T12:00:00`).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }) });
  return fileResponse(pdf, `${co.number}.pdf`, "pdf", true);
}
