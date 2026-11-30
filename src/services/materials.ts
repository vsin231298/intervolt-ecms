/**
 * Field material requests and daily material used.
 * Guys: request → Pending; office marks Processed, then Delivered; guy taps Received with a packing-slip photo.
 * Daily: guys send "material used today" per job; office sees consumption by job and day.
 */
import { z } from "zod";
import type { Role } from "@prisma/client";
import { prisma, tx } from "@/lib/db";
import type { Actor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { can, isFieldOnly } from "@/lib/rbac";
import { ForbiddenError, NotFoundError, UserError, assert } from "@/lib/errors";
import { zOptDate, zOptText, zText } from "@/lib/forms";
import { notifyRoles, notifyUsers } from "@/lib/notify";
import { nextProjectNumber } from "@/lib/numbering";
import { addDays, today } from "@/lib/dates";
import { loadProject } from "./projects";
import { assertFieldAccess, workerForUser } from "./labour";
import { uploadDocument, type UploadFile } from "./documents";

/** Who in the office gets new requests. */
export const MATERIAL_OFFICE_ROLES: Role[] = ["ADMIN", "PROJECT_MANAGER", "PROCUREMENT", "OFFICE_ADMIN"];

/** Anyone in the office (not field-only) who can see jobs. */
export function isMaterialOffice(actor: Actor) {
  return !isFieldOnly(actor.role) && (can(actor.role, "jobs.view") || can(actor.role, "procurement.edit"));
}
function requireOffice(actor: Actor) {
  if (!isMaterialOffice(actor)) throw new ForbiddenError();
}

/** Field wording. */
export const FIELD_STATUS: Record<string, string> = { REQUESTED: "Pending", ORDERED: "Processed", PROCESSED: "Processed", DELIVERED: "Delivered", RECEIVED: "Received", CANCELLED: "Cancelled" };

const qtyNum = z.preprocess((v) => (typeof v === "string" ? Number(v.trim().replace(",", ".")) : v), z.number({ invalid_type_error: "Enter a quantity" }).finite().positive("Quantity must be more than 0").max(1e6));
export const itemSchema = z.object({ description: zText(300), quantity: qtyNum, unit: z.preprocess((v) => (v === "" || v == null ? "ea" : v), zText(20)) });

/** Rows from the phone form: blank rows are skipped; a row with a name needs a qty. */
export function parseItems(names: string[], qtys: string[], units: string[]) {
  const out: z.infer<typeof itemSchema>[] = [];
  names.forEach((n, i) => {
    const description = n.trim();
    if (!description && !(qtys[i] ?? "").trim()) return;
    if (!description) throw new UserError("Each item needs a name.");
    const r = itemSchema.safeParse({ description, quantity: qtys[i] ?? "", unit: units[i] ?? "" });
    if (!r.success) throw new UserError(`${description}: ${r.error.issues[0].message}`);
    out.push(r.data);
  });
  return out;
}

export const requestSchema = z.object({ neededBy: zOptDate, notes: zOptText(1000) });

export async function requestMaterial(actor: Actor, projectId: string, items: z.infer<typeof itemSchema>[], input: z.infer<typeof requestSchema>, photos: UploadFile[] = []) {
  assert(can(actor.role, "field.use") || isMaterialOffice(actor), "Not allowed.");
  await assertFieldAccess(actor, projectId);
  assert(items.length, "Add at least one item.");
  assert(items.length <= 60, "At most 60 items per request.");
  assert(photos.length <= 5, "At most 5 photos.");
  assert(photos.every((f) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/i.test(f.name)), "Photos only.");
  if (input.neededBy) assert(input.neededBy >= addDays(today(), -1), "Needed-by date is in the past.");
  return tx(async (t) => {
    const p = await loadProject(t, projectId);
    assert(p.stage !== "CLOSED", "This job is closed. Call office.");
    const number = await nextProjectNumber(t, p.id, p.number, "MR");
    const mr = await t.materialRequest.create({ data: { projectId, number, requestedById: actor.id, neededBy: input.neededBy, notes: input.notes, lines: { create: items } } });
    for (const f of photos) {
      await uploadDocument(actor, { projectId, module: "PROCUREMENT", category: "Material request photo", title: `Material request photo – ${f.name}`, entityType: "MaterialRequest", entityId: mr.id }, f, t);
    }
    await audit(t, actor, { action: "materialRequest.create", entityType: "MaterialRequest", entityId: mr.id, projectId, summary: `${number}: ${actor.name} requested ${items.length} item(s)` });
    const when = input.neededBy ? ` · needed ${input.neededBy.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}` : "";
    await notifyRoles(t, MATERIAL_OFFICE_ROLES, { type: "material.request", title: `Material request: ${p.name}`, body: `${actor.name}: ${items.slice(0, 3).map((i) => `${i.quantity} ${i.unit} ${i.description}`).join(", ")}${items.length > 3 ? ` +${items.length - 3} more` : ""}${when}`, link: "/materials", projectId }, actor.id);
    return mr;
  });
}

const STEP = {
  PROCESSED: { from: ["REQUESTED", "ORDERED"], at: "processedAt", by: "processedById", word: "Processed" },
  DELIVERED: { from: ["REQUESTED", "ORDERED", "PROCESSED"], at: "deliveredAt", by: "deliveredById", word: "Delivered" },
} as const;

/** Office: Pending → Processed → Delivered (Delivered can skip Processed). Optional note the guy sees. */
export async function setRequestStatus(actor: Actor, id: string, status: "PROCESSED" | "DELIVERED", note?: string) {
  requireOffice(actor);
  const step = STEP[status];
  return tx(async (t) => {
    const mr = await t.materialRequest.findUnique({ where: { id }, include: { project: true } });
    if (!mr) throw new NotFoundError("Material request");
    assert((step.from as readonly string[]).includes(mr.status), `Already ${FIELD_STATUS[mr.status].toLowerCase()}.`);
    const officeNote = note?.trim() ? note.trim().slice(0, 500) : mr.officeNote;
    await t.materialRequest.update({ where: { id }, data: { status, [step.at]: new Date(), [step.by]: actor.id, officeNote } });
    await audit(t, actor, { action: `materialRequest.${status.toLowerCase()}`, entityType: "MaterialRequest", entityId: id, projectId: mr.projectId, summary: `${mr.number}: ${step.word}${note?.trim() ? ` (${note.trim()})` : ""}` });
    await notifyUsers(t, [mr.requestedById], { type: "material.status", title: `Material ${step.word.toLowerCase()}: ${mr.project.name}`, body: officeNote ?? undefined, link: `/field/materials`, projectId: mr.projectId }, actor.id);
  });
}

/** Guy (or office for him): got it on site. Packing slip photo(s) recommended. */
export async function receiveRequest(actor: Actor, id: string, slips: UploadFile[], note?: string) {
  const mr = await prisma.materialRequest.findUnique({ where: { id }, include: { project: true } });
  if (!mr) throw new NotFoundError("Material request");
  if (mr.requestedById !== actor.id && !isMaterialOffice(actor)) await assertFieldAccess(actor, mr.projectId);
  assert(["REQUESTED", "ORDERED", "PROCESSED", "DELIVERED"].includes(mr.status), mr.status === "RECEIVED" ? "Already received." : "This request was cancelled.");
  assert(slips.length <= 5, "At most 5 photos.");
  return tx(async (t) => {
    for (const f of slips) {
      await uploadDocument(actor, { projectId: mr.projectId, module: "PROCUREMENT", category: "Packing slip", title: `Packing slip – ${mr.project.name}`, entityType: "MaterialRequest", entityId: mr.id }, f, t);
    }
    const receivedNote = note?.trim() ? note.trim().slice(0, 1000) : null;
    await t.materialRequest.update({ where: { id }, data: { status: "RECEIVED", receivedAt: new Date(), receivedById: actor.id, receivedNote } });
    await audit(t, actor, { action: "materialRequest.received", entityType: "MaterialRequest", entityId: id, projectId: mr.projectId, summary: `${mr.number}: received by ${actor.name}${slips.length ? ` (${slips.length} packing slip photo${slips.length > 1 ? "s" : ""})` : ", no packing slip"}${receivedNote ? `: ${receivedNote}` : ""}` });
    if (receivedNote) await notifyRoles(t, MATERIAL_OFFICE_ROLES, { type: "material.received", title: `Material received with a note: ${mr.project.name}`, body: `${actor.name}: ${receivedNote.slice(0, 160)}`, link: "/materials?tab=received", projectId: mr.projectId }, actor.id);
  });
}

/** Guy can cancel his own while still Pending; office any time before Received. */
export async function cancelRequest(actor: Actor, id: string) {
  const mr = await prisma.materialRequest.findUnique({ where: { id }, include: { project: true } });
  if (!mr) throw new NotFoundError("Material request");
  const office = isMaterialOffice(actor);
  if (!office) assert(mr.requestedById === actor.id && mr.status === "REQUESTED", "Only Pending requests can be cancelled. Call office.");
  assert(!["RECEIVED", "CANCELLED"].includes(mr.status), "Can't cancel this one.");
  await tx(async (t) => {
    await t.materialRequest.update({ where: { id }, data: { status: "CANCELLED" } });
    await audit(t, actor, { action: "materialRequest.cancel", entityType: "MaterialRequest", entityId: id, projectId: mr.projectId, summary: `${mr.number}: cancelled by ${actor.name}` });
    if (office && mr.requestedById !== actor.id) await notifyUsers(t, [mr.requestedById], { type: "material.status", title: `Material request cancelled: ${mr.project.name}`, link: "/field/materials", projectId: mr.projectId }, actor.id);
  });
}

// ─────────────── Daily material used ───────────────

export async function logDailyUsage(actor: Actor, projectId: string, usedOn: Date, items: z.infer<typeof itemSchema>[], note?: string) {
  assert(can(actor.role, "field.use") || can(actor.role, "materials.edit"), "Not allowed.");
  await assertFieldAccess(actor, projectId);
  assert(items.length, "Add at least one item.");
  assert(items.length <= 80, "At most 80 items at a time.");
  assert(usedOn <= addDays(today(), 1) && usedOn >= addDays(today(), -14), "Pick a date in the last two weeks.");
  const worker = await workerForUser(actor.id);
  return tx(async (t) => {
    const p = await loadProject(t, projectId);
    await t.materialUsage.createMany({ data: items.map((i) => ({ projectId, description: i.description, quantity: i.quantity, unit: i.unit, usedOn, note: note?.trim() || null, workerId: worker?.id ?? null, createdById: actor.id })) });
    await audit(t, actor, { action: "material.daily", entityType: "Project", entityId: projectId, projectId, summary: `${p.number}: ${actor.name} sent material used ${usedOn.toISOString().slice(0, 10)} (${items.length} item(s))` });
    return items.length;
  });
}

/** Has this person sent material used for this job today? (clock-out reminder) */
export async function sentUsageToday(userId: string, projectId: string) {
  return (await prisma.materialUsage.count({ where: { projectId, createdById: userId, usedOn: today() } })) > 0;
}

// ─────────────── Read models ───────────────

const withDocs = async <T extends { id: string }>(rows: T[]) => {
  const docs = rows.length ? await prisma.document.findMany({ where: { entityType: "MaterialRequest", entityId: { in: rows.map((r) => r.id) } }, include: { versions: { orderBy: { revision: "desc" }, take: 1 } }, orderBy: { createdAt: "asc" } }) : [];
  return rows.map((r) => {
    const mine = docs.filter((d) => d.entityId === r.id && d.versions[0]);
    return { ...r, photos: mine.filter((d) => d.category !== "Packing slip").map((d) => d.versions[0].id), slips: mine.filter((d) => d.category === "Packing slip").map((d) => d.versions[0].id) };
  });
};

export async function myRequests(actor: Actor, projectId?: string) {
  const rows = await prisma.materialRequest.findMany({
    where: { requestedById: actor.id, ...(projectId ? { projectId } : {}), OR: [{ status: { notIn: ["RECEIVED", "CANCELLED"] } }, { createdAt: { gte: addDays(today(), -30) } }] },
    include: { lines: true, project: { select: { id: true, name: true, location: true } } },
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  return withDocs(rows);
}

export const OFFICE_TABS = ["pending", "processed", "delivered", "received", "used"] as const;
export type OfficeTab = (typeof OFFICE_TABS)[number];
const TAB_STATUS: Record<Exclude<OfficeTab, "used">, string[]> = { pending: ["REQUESTED"], processed: ["ORDERED", "PROCESSED"], delivered: ["DELIVERED"], received: ["RECEIVED"] };

export async function officeRequests(actor: Actor, tab: Exclude<OfficeTab, "used">, opts: { from?: Date; to?: Date; projectId?: string } = {}) {
  requireOffice(actor);
  const rows = await prisma.materialRequest.findMany({
    where: {
      status: { in: TAB_STATUS[tab] as never },
      ...(opts.projectId ? { projectId: opts.projectId } : {}),
      ...(tab === "received" ? { receivedAt: { gte: opts.from ?? addDays(today(), -30), ...(opts.to ? { lt: addDays(opts.to, 1) } : {}) } } : {}),
    },
    include: { lines: true, project: { select: { id: true, name: true, number: true, location: true, siteContactName: true, client: { select: { name: true } } } } },
    orderBy: tab === "pending" ? [{ neededBy: "asc" }, { createdAt: "asc" }] : [{ createdAt: "desc" }],
    take: 300,
  });
  const ids = [...new Set(rows.flatMap((r) => [r.requestedById, r.processedById, r.deliveredById, r.receivedById].filter(Boolean) as string[]))];
  const users = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return (await withDocs(rows)).map((r) => ({ ...r, requestedBy: users.get(r.requestedById) ?? "?", who: (id: string | null) => (id ? users.get(id) ?? "?" : null) }));
}

export async function officeCounts(actor: Actor) {
  if (!isMaterialOffice(actor)) return { pending: 0, processed: 0, delivered: 0 };
  const g = await prisma.materialRequest.groupBy({ by: ["status"], where: { status: { in: ["REQUESTED", "ORDERED", "PROCESSED", "DELIVERED"] } }, _count: true });
  const n = (s: string[]) => g.filter((x) => s.includes(x.status)).reduce((a, x) => a + x._count, 0);
  return { pending: n(["REQUESTED"]), processed: n(["ORDERED", "PROCESSED"]), delivered: n(["DELIVERED"]) };
}

export async function pendingMaterialCount(role: Role) {
  if (isFieldOnly(role)) return 0;
  return prisma.materialRequest.count({ where: { status: "REQUESTED" } });
}

/** Material used, grouped by day → job → person. */
export async function usageReport(actor: Actor, from: Date, to: Date, projectId?: string) {
  requireOffice(actor);
  const rows = await prisma.materialUsage.findMany({
    where: { usedOn: { gte: from, lte: to }, ...(projectId ? { projectId } : {}) },
    include: { project: { select: { id: true, name: true, number: true, location: true } }, worker: { select: { name: true } } },
    orderBy: [{ usedOn: "desc" }, { createdAt: "asc" }],
    take: 3000,
  });
  // Totals per job + item (same name and unit)
  const totals = new Map<string, { project: string; description: string; unit: string; qty: number }>();
  for (const r of rows) {
    const k = `${r.projectId}|${r.description.trim().toLowerCase()}|${r.unit.toLowerCase()}`;
    const cur = totals.get(k) ?? { project: r.project.name, description: r.description.trim(), unit: r.unit, qty: 0 };
    cur.qty += Number(r.quantity);
    totals.set(k, cur);
  }
  return { rows, totals: [...totals.values()].sort((a, b) => a.project.localeCompare(b.project) || a.description.localeCompare(b.description)) };
}

/** Item names for suggestions: job material list + what was requested/used on this job before. */
export async function itemSuggestions(projectId: string) {
  const [a, b, c] = await Promise.all([
    prisma.materialItem.findMany({ where: { projectId }, select: { description: true }, take: 300 }),
    prisma.materialRequestLine.findMany({ where: { materialRequest: { projectId } }, select: { description: true }, distinct: ["description"], take: 300 }),
    prisma.materialUsage.findMany({ where: { projectId }, select: { description: true }, distinct: ["description"], take: 300 }),
  ]);
  return [...new Set([...a, ...b, ...c].map((x) => x.description.trim()).filter(Boolean))].sort();
}
