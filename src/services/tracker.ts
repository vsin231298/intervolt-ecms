/**
 * Job tracker: search jobs by name / WO # / client / address, then see the whole life line of one job:
 * material (requests, office deliveries, pickups, POs), labour (who worked which days), work orders,
 * change orders, billing, drawings and photos, in one place.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { Actor } from "@/lib/actor";
import { requirePerm } from "@/lib/actor";
import { NotFoundError } from "@/lib/errors";

const LIVE = ["ACTIVATION", "EXECUTION", "CLOSEOUT", "CLOSED"] as const;

export type JobStatus = { label: string; tone: "blue" | "green" | "amber" | "gray" | "red" };

/** One plain status for a job, from stage + billing sheet. */
export function jobStatus(p: { stage: string; closeReason: string | null; pendingReview: boolean; billedAt: Date | null; billingSheet: { status: string } | null }): JobStatus {
  const bs = p.billingSheet?.status;
  if (p.pendingReview) return { label: "Needs office review", tone: "amber" };
  if (bs === "CANCELLED") return { label: "Cancelled", tone: "red" };
  if (bs === "BILLED" || p.billedAt) return { label: "Billed", tone: "green" };
  if (bs === "READY") return { label: "Ready to bill", tone: "amber" };
  if (p.stage === "CLOSED") return { label: p.closeReason === "CANCELLED" || p.closeReason === "LOST" ? "Cancelled" : "Closed", tone: "gray" };
  if (p.stage === "CLOSEOUT") return { label: "Closeout", tone: "blue" };
  if (p.stage === "ACTIVATION") return { label: "Starting", tone: "blue" };
  return { label: "On going", tone: "blue" };
}

export async function searchJobs(actor: Actor, q: string) {
  requirePerm(actor, "jobs.view");
  const words = q.trim().split(/\s+/).filter(Boolean).slice(0, 5);
  const where: Prisma.ProjectWhereInput = {
    stage: { in: [...LIVE] },
    mergedIntoId: null,
    AND: words.map((w) => ({
      OR: [
        { number: { contains: w, mode: "insensitive" } },
        { name: { contains: w, mode: "insensitive" } },
        { location: { contains: w, mode: "insensitive" } },
        { siteContactName: { contains: w, mode: "insensitive" } },
        { client: { name: { contains: w, mode: "insensitive" } } },
        { clientProjectNo: { contains: w, mode: "insensitive" } },
        { materialRequests: { some: { jobName: { contains: w, mode: "insensitive" } } } },
      ],
    })),
  };
  const rows = await prisma.project.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: words.length ? 50 : 15,
    select: {
      id: true, number: true, name: true, location: true, siteContactName: true, stage: true, closeReason: true, pendingReview: true, billedAt: true, jobType: true, updatedAt: true, startDate: true,
      client: { select: { name: true } }, billingSheet: { select: { status: true } },
      _count: { select: { materialRequests: true, timeEntries: true, changeOrders: true } },
    },
  });
  return rows.map((r) => ({ ...r, status: jobStatus(r) }));
}

const fileUrl = (versionId: string) => `/api/files/${versionId}?inline=1`;
const isImg = (mime: string) => mime.startsWith("image/");

export type Pic = { url: string; label: string; image: boolean };
export type TimelineEvent = { at: Date; kind: "material" | "delivery" | "labour" | "workorder" | "change" | "billing" | "update" | "doc" | "job"; title: string; who?: string | null; detail?: string | null; pics?: Pic[]; href?: string };

export async function jobLifeline(actor: Actor, id: string) {
  requirePerm(actor, "jobs.view");
  const p = await prisma.project.findUnique({
    where: { id },
    include: {
      client: { select: { name: true } }, projectManager: { select: { name: true } }, billingSheet: true, contract: true,
    },
  });
  if (!p) throw new NotFoundError("Job");
  const [mrs, pos, time, clocks, signoffs, cos, invoices, updates, docs, upcoming, stageHist] = await Promise.all([
    prisma.materialRequest.findMany({ where: { projectId: id }, include: { lines: true, files: true }, orderBy: { createdAt: "asc" } }),
    prisma.purchaseOrder.findMany({ where: { projectId: id }, include: { supplier: { select: { name: true } }, receipts: true }, orderBy: { createdAt: "asc" } }),
    prisma.timeEntry.findMany({ where: { projectId: id }, include: { worker: { select: { id: true, name: true } } }, orderBy: { date: "asc" } }),
    prisma.clockEntry.findMany({ where: { projectId: id, clockOutAt: null }, include: { worker: { select: { name: true } } } }),
    prisma.workOrderSignoff.findMany({ where: { projectId: id }, orderBy: { createdAt: "asc" } }),
    prisma.changeOrder.findMany({ where: { projectId: id }, orderBy: { createdAt: "asc" } }),
    prisma.invoice.findMany({ where: { projectId: id }, orderBy: { invoiceDate: "asc" } }),
    prisma.fieldUpdate.findMany({ where: { projectId: id }, include: { author: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.document.findMany({ where: { projectId: id }, include: { versions: { orderBy: { revision: "desc" }, take: 1 }, folder: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.labourAssignment.findMany({ where: { projectId: id, publishedAt: { not: null }, date: { gte: new Date(new Date().toISOString().slice(0, 10)) } }, include: { worker: { select: { name: true } } }, orderBy: { date: "asc" }, take: 30 }),
    prisma.stageHistory.findMany({ where: { projectId: id }, orderBy: { at: "asc" } }),
  ]);

  const userIds = new Set<string>();
  mrs.forEach((m) => [m.requestedById, m.processedById, m.deliveredById, m.receivedById].forEach((u) => u && userIds.add(u)));
  signoffs.forEach((s) => userIds.add(s.completedById));
  if (p.billingSheet?.billedById) userIds.add(p.billingSheet.billedById);
  if (p.billingSheet?.readyById) userIds.add(p.billingSheet.readyById);
  cos.forEach((c) => c.createdById && userIds.add(c.createdById));
  const names = new Map((await prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const who = (u: string | null | undefined) => (u ? names.get(u) ?? null : null);

  // Photos attached to things (work orders, field updates, POs...) by entity.
  const byEntity = new Map<string, Pic[]>();
  for (const d of docs) {
    const v = d.versions[0];
    if (!v || !d.entityType || !d.entityId) continue;
    const k = `${d.entityType}:${d.entityId}`;
    byEntity.set(k, [...(byEntity.get(k) ?? []), { url: fileUrl(v.id), label: d.category, image: isImg(v.mimeType) }]);
  }
  const mrPics = (m: (typeof mrs)[number], kind?: string) => m.files.filter((f) => !kind || f.kind === kind).map((f) => ({ url: `/api/material-files/${f.id}?inline=1`, label: f.kind === "SLIP" ? "Packing slip" : "Photo", image: isImg(f.mimeType) }));
  const itemsText = (m: (typeof mrs)[number]) => m.lines.map((l) => `${Number(l.quantity)} ${l.unit} ${l.description}`).join(", ");

  const ev: TimelineEvent[] = [];
  ev.push({ at: p.createdAt, kind: "job", title: `Job created${p.pendingReview ? " (from the field)" : ""}`, detail: [p.client?.name, p.location].filter(Boolean).join(" · ") });
  for (const m of mrs) {
    if (m.source === "DELIVERY") {
      ev.push({ at: m.createdAt, kind: "delivery", title: "Material delivered to office", who: who(m.requestedById), detail: [m.jobName ? `“${m.jobName}”` : null, itemsText(m), m.notes].filter(Boolean).join(" · "), pics: mrPics(m), href: "/materials?tab=arrivals" });
      continue;
    }
    if (m.source === "PICKUP") {
      ev.push({ at: m.createdAt, kind: "material", title: "Picked up material from office", who: who(m.requestedById), detail: [itemsText(m), m.notes].filter(Boolean).join(" · "), pics: mrPics(m) });
      continue;
    }
    ev.push({ at: m.createdAt, kind: "material", title: `Material requested${m.status === "CANCELLED" ? " (cancelled)" : ""}`, who: who(m.requestedById), detail: [itemsText(m), m.notes ? `Note: ${m.notes}` : null].filter(Boolean).join(" · "), pics: mrPics(m, "PHOTO") });
    if (m.processedAt) ev.push({ at: m.processedAt, kind: "material", title: "Material processed by office", who: who(m.processedById), detail: m.officeNote });
    if (m.deliveredAt) ev.push({ at: m.deliveredAt, kind: "material", title: "Material delivered to site", who: who(m.deliveredById) });
    if (m.receivedAt) ev.push({ at: m.receivedAt, kind: "material", title: "Material received on site", who: who(m.receivedById), detail: m.receivedNote, pics: mrPics(m, "SLIP") });
  }
  for (const po of pos) {
    if (po.issuedAt) ev.push({ at: po.issuedAt, kind: "material", title: `PO ${po.number} issued to ${po.supplier.name}`, detail: `$${Number(po.total).toFixed(2)}`, pics: byEntity.get(`PurchaseOrder:${po.id}`), href: `/jobs/${id}/procurement/${po.id}` });
    for (const r of po.receipts) ev.push({ at: r.createdAt, kind: "material", title: `PO ${po.number} received`, detail: [r.reference, r.notes].filter(Boolean).join(" · ") });
  }
  // Labour: one event per day, listing who worked.
  const days = new Map<string, { date: Date; people: Map<string, number> }>();
  for (const t of time) {
    const k = t.date.toISOString().slice(0, 10);
    const d = days.get(k) ?? { date: t.date, people: new Map() };
    d.people.set(t.worker.name, (d.people.get(t.worker.name) ?? 0) + Number(t.regularHours) + Number(t.overtimeHours));
    days.set(k, d);
  }
  for (const d of days.values()) {
    const total = [...d.people.values()].reduce((a, b) => a + b, 0);
    ev.push({ at: new Date(d.date.getTime() + 20 * 3600e3), kind: "labour", title: `${d.people.size} on site · ${total} h`, detail: [...d.people].map(([n, h]) => `${n} ${h} h`).join(", ") });
  }
  for (const s of signoffs) {
    ev.push({ at: s.createdAt, kind: "workorder", title: `Work order sent${s.markedComplete || s.jobStatus === "COMPLETE" ? " (job complete)" : ""}`, who: who(s.completedById), detail: [s.workSummary, s.customerName ? `Signed by ${s.customerName}` : null].filter(Boolean).join(" · "), pics: byEntity.get(`WorkOrderSignoff:${s.id}`) });
  }
  for (const u of updates) ev.push({ at: u.createdAt, kind: "update", title: u.kind === "ISSUE" ? "Issue reported" : "Site update", who: u.author.name, detail: u.message, pics: byEntity.get(`FieldUpdate:${u.id}`) });
  for (const c of cos) {
    ev.push({ at: c.createdAt, kind: "change", title: `Change order ${c.number}: ${c.title}`, who: who(c.createdById), detail: `$${Number(c.proposedAmount).toFixed(2)} proposed`, pics: byEntity.get(`ChangeOrder:${c.id}`), href: `/jobs/${id}/changes` });
    if (c.decidedAt) ev.push({ at: c.decidedAt, kind: "change", title: `Change order ${c.number} ${c.status === "APPROVED" ? "approved" : "rejected"}`, detail: c.approvedAmount != null ? `$${Number(c.approvedAmount).toFixed(2)}` : c.decisionNote });
  }
  const bs = p.billingSheet;
  if (bs?.readyAt) ev.push({ at: bs.readyAt, kind: "billing", title: "Ready to bill", who: who(bs.readyById) });
  if (bs?.billedAt) ev.push({ at: bs.billedAt, kind: "billing", title: `Billed${bs.qbInvoiceNo ? ` · QuickBooks #${bs.qbInvoiceNo}` : ""}`, who: who(bs.billedById) });
  if (bs?.cancelledAt) ev.push({ at: bs.cancelledAt, kind: "billing", title: "Cancelled, no bill", detail: bs.cancelReason });
  for (const i of invoices) if (i.status !== "DRAFT") ev.push({ at: i.submittedAt ?? i.createdAt, kind: "billing", title: `Invoice ${i.number} ${i.status === "VOID" ? "voided" : "sent"}`, detail: `$${Number(i.total).toFixed(2)}${Number(i.paidAmount) ? ` · paid $${Number(i.paidAmount).toFixed(2)}` : ""}` });
  for (const h of stageHist) {
    const to = h.toStage;
    if (to === "CLOSED" || to === "CLOSEOUT") ev.push({ at: h.at, kind: "job", title: to === "CLOSED" ? "Job closed" : "Moved to closeout" });
  }
  ev.sort((a, b) => b.at.getTime() - a.at.getTime());

  // Totals
  const field = mrs.filter((m) => m.source === "REQUEST");
  const mat = {
    requests: field.length,
    open: field.filter((m) => ["REQUESTED", "ORDERED", "PROCESSED", "DELIVERED"].includes(m.status)).length,
    received: field.filter((m) => m.status === "RECEIVED").length,
    cancelled: field.filter((m) => m.status === "CANCELLED").length,
    pickups: mrs.filter((m) => m.source === "PICKUP").length,
    officeDeliveries: mrs.filter((m) => m.source === "DELIVERY").length,
    poCount: pos.filter((o) => o.status !== "CANCELLED" && o.status !== "DRAFT").length,
    poTotal: pos.filter((o) => o.status !== "CANCELLED" && o.status !== "DRAFT").reduce((a, o) => a + Number(o.total), 0),
    poOpen: pos.filter((o) => o.status === "ISSUED" || o.status === "PARTIALLY_RECEIVED").length,
  };
  const perWorker = new Map<string, { name: string; days: Set<string>; hours: number; ot: number }>();
  for (const t of time) {
    const w = perWorker.get(t.worker.id) ?? { name: t.worker.name, days: new Set(), hours: 0, ot: 0 };
    w.days.add(t.date.toISOString().slice(0, 10)); w.hours += Number(t.regularHours) + Number(t.overtimeHours); w.ot += Number(t.overtimeHours);
    perWorker.set(t.worker.id, w);
  }
  const labour = {
    hours: time.reduce((a, t) => a + Number(t.regularHours) + Number(t.overtimeHours), 0),
    ot: time.reduce((a, t) => a + Number(t.overtimeHours), 0),
    cost: time.reduce((a, t) => a + Number(t.cost), 0),
    days: days.size,
    first: time[0]?.date ?? null,
    last: time[time.length - 1]?.date ?? null,
    workers: [...perWorker.values()].map((w) => ({ name: w.name, days: w.days.size, hours: w.hours, ot: w.ot })).sort((a, b) => b.hours - a.hours),
    onSiteNow: clocks.map((c) => ({ name: c.worker.name, since: c.clockInAt })),
    upcoming: upcoming.map((a) => ({ name: a.worker.name, date: a.date, start: a.startTime })),
  };
  const valid = invoices.filter((i) => i.status !== "DRAFT" && i.status !== "VOID");
  const billing = {
    sheet: bs?.status ?? null,
    qb: bs?.qbInvoiceNo ?? null,
    invoiced: valid.reduce((a, i) => a + Number(i.total), 0),
    paid: valid.reduce((a, i) => a + Number(i.paidAmount), 0),
    invoices: invoices.length,
    contract: p.contract ? Number(p.contract.currentValue) : null,
  };
  const changes = {
    count: cos.length,
    approved: cos.filter((c) => c.status === "APPROVED").reduce((a, c) => a + Number(c.approvedAmount ?? c.proposedAmount), 0),
    pending: cos.filter((c) => c.status === "SUBMITTED" || c.status === "DRAFT").length,
    list: cos.map((c) => ({ id: c.id, number: c.number, title: c.title, status: c.status, amount: Number(c.approvedAmount ?? c.proposedAmount) })),
  };
  // Drawings & documents (not the small field photos already in the timeline)
  const library = docs.filter((d) => d.versions[0]).map((d) => ({ id: d.id, title: d.title, category: d.category, folder: d.folder?.name ?? null, url: fileUrl(d.versions[0].id), image: isImg(d.versions[0].mimeType), at: d.versions[0].uploadedAt, rev: d.versions[0].revisionLabel ?? (d.versions[0].revision > 1 ? `Rev ${d.versions[0].revision}` : null), entity: d.entityType }));
  const drawings = library.filter((d) => /drawing|plan|layout|sld|schematic/i.test(`${d.category} ${d.folder ?? ""} ${d.title}`) || d.entity === "ShopDrawing");
  const photos = library.filter((d) => d.image && !drawings.includes(d));
  const otherDocs = library.filter((d) => !d.image && !drawings.includes(d));
  const mrPhotos = mrs.flatMap((m) => m.files.filter((f) => isImg(f.mimeType)).map((f) => ({ url: `/api/material-files/${f.id}?inline=1`, label: f.kind === "SLIP" ? "Packing slip" : m.source === "DELIVERY" ? "Office delivery" : "Material photo", at: f.createdAt })));

  return { project: p, status: jobStatus(p), timeline: ev, mat, labour, billing, changes, drawings, photos: [...photos.map((d) => ({ url: d.url, label: d.category, at: d.at })), ...mrPhotos].sort((a, b) => b.at.getTime() - a.at.getTime()), otherDocs };
}
