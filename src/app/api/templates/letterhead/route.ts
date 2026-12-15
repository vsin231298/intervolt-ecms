import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { can, isFieldOnly } from "@/lib/rbac";
import { fileResponse } from "@/lib/exporting";
import { letterheadPdf, type LetterLine } from "@/lib/letterhead";

const num = (v: unknown) => {
  const s = String(v ?? "").replace(/[$,\s]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

// The Templates form posts here and gets the PDF back. Nothing is saved.
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (isFieldOnly(user.role) || !can(user.role, "jobs.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const f = await req.formData();
  const s = (k: string) => String(f.get(k) ?? "").trim();
  let raw: { description?: string; qty?: string; unit?: string; unitPrice?: string; amount?: string }[] = [];
  try {
    raw = JSON.parse(s("lines") || "[]");
  } catch {
    raw = [];
  }
  const lines: LetterLine[] = raw.slice(0, 200).map((l) => {
    const qty = num(l.qty);
    const unitPrice = num(l.unitPrice);
    const amount = qty != null && unitPrice != null ? Math.round(qty * unitPrice * 100) / 100 : num(l.amount) ?? 0;
    return { description: String(l.description ?? "").slice(0, 2000), qty, unit: String(l.unit ?? "").slice(0, 20), unitPrice, amount };
  }).filter((l) => l.description.trim() || l.amount);
  const title = (s("title") === "Other" ? s("customTitle") : s("title")) || "Change Order";
  const dateRaw = s("date");
  const date = dateRaw ? new Date(`${dateRaw}T12:00:00`).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }) : "";
  const pdf = await letterheadPdf({
    title: title.slice(0, 40),
    number: s("number"),
    to: s("to"),
    date,
    projectNo: s("projectNo"),
    project: s("project"),
    subject: s("subject"),
    body: s("body"),
    lines,
    hstPercent: f.get("hst") ? num(s("hstPercent")) ?? 13 : null,
    notes: s("notes"),
    signature: !!f.get("signature"),
  });
  const name = [title, s("number"), s("projectNo")].filter(Boolean).join(" ").replace(/[^\w .#-]+/g, "").trim() || "document";
  return fileResponse(pdf, `${name}.pdf`, "pdf", true);
}
