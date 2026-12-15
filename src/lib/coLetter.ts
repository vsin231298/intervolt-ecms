import type { ChangeOrder, ChangeOrderLine, Organization, Project } from "@prisma/client";
import type { LetterLine } from "@/lib/letterhead";

type Co = ChangeOrder & { lines: ChangeOrderLine[]; project: Project & { client: Organization | null } };

/** A saved change order turned into letterhead fields (date as yyyy-mm-dd). */
export function coLetter(co: Co) {
  const n = (v: unknown) => Number(v ?? 0);
  const lines: LetterLine[] = co.lines.filter((l) => l.category !== "LABOUR").map((l) => ({
    description: l.description, qty: n(l.quantity), unit: l.unit, unitPrice: n(l.unitPrice), amount: Math.round(n(l.quantity) * n(l.unitPrice) * 100) / 100,
  }));
  if (n(co.labourCost)) lines.push({ description: `Labour (${n(co.labourHours)} h)`, qty: n(co.labourHours), unit: "h", unitPrice: n(co.labourRate), amount: n(co.labourCost) });
  if (n(co.otherCost)) lines.push({ description: "Other", amount: n(co.otherCost) });
  const markup = Math.round((n(co.proposedAmount) - n(co.materialCost) - n(co.labourCost) - n(co.otherCost)) * 100) / 100;
  if (markup) lines.push({ description: `Overhead & profit (${n(co.markupPercent)}%)`, amount: markup });
  const to = [co.project.client?.name, co.project.client?.address].filter(Boolean).join("\n");
  const when = co.submittedAt ?? co.createdAt;
  return {
    title: "Change Order",
    number: co.number,
    to,
    date: when.toLocaleDateString("en-CA", { timeZone: "America/Toronto" }),
    projectNo: co.project.number,
    project: co.project.name,
    subject: co.title,
    body: co.description,
    lines,
    hstPercent: null as number | null,
    notes: co.scheduleImpactDays ? `Schedule impact: ${co.scheduleImpactDays} working day(s).` : "",
    signature: false,
  };
}
