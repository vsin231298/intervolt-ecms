/**
 * Field material requests and daily material used.
 * Electrician types the job name and requests → Pending; office tags it to a job (WO #), marks Processed, then Delivered;
 * electrician taps Received with a packing-slip photo. "Picked up from office" is logged straight as Received.
 * Daily: electricians send "material used today" per job; office sees consumption by job and day.
 */
import { z } from "zod";
import type { Role } from "@prisma/client";
import { prisma, tx, type Tx } from "@/lib/db";
import type { Actor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { can, isFieldOnly } from "@/lib/rbac";
import { ForbiddenError, NotFoundError, UserError, assert } from "@/lib/errors";
import { zOptDate, zOptText, zText } from "@/lib/forms";
import { notifyRoles, notifyUsers } from "@/lib/notify";
import { nextCounter } from "@/lib/numbering";
import { addDays, today } from "@/lib/dates";
import { loadProject } from "./projects";
import { assertFieldAccess, workerForUser } from "./labour";
import { storeFile, type UploadFile } from "./documents";
import { storage } from "@/lib/storage";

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

export const jobLabel = (j: { name: string; location: string | null; siteContactName: string | null; client: { name: string } | null }) =>
  [j.client?.name ?? j.siteContactName ?? j.name, j.location].filter(Boolean).join(" · ");

export const requestSchema = z.object({ jobName: zOptText(200), neededBy: zOptDate, notes: zOptText(1000), source: z.enum(["REQUEST", "PICKUP", "DELIVERY"]).default("REQUEST") });

const isImage = (f: UploadFile) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/i.test(f.name);
const label = (mr: { jobName: string | null; project: { name: string } | null }) => mr.project?.name ?? mr.jobName ?? "No job";

async function saveFiles(t: Tx, actor: Actor, materialRequestId: string, kind: "PHOTO" | "SLIP", files: UploadFile[]) {
  for (const f of files) {
    const stored = await storeFile(f);
    await t.materialRequestFile.create({ data: { materialRequestId, kind, fileName: f.name, mimeType: f.type || "application/octet-stream", size: f.data.length, storageKey: stored.key, createdById: actor.id } });
  }
}

/**
 * Electrician request (or "picked up from office" log). Job is what they typed; projectId is set when
 * they send it from inside a job page. Office can tag it to a job (WO #) later.
 */
export async function requestMaterial(actor: Actor, projectId: string | null, items: z.infer<typeof itemSchema>[], raw: z.input<typeof requestSchema>, photos: UploadFile[] = []) {
  const input = requestSchema.parse(raw);
  assert(can(actor.role, "field.use") || isMaterialOffice(actor), "Not allowed.");
  const jobName = input.jobName?.trim() || null;
  const delivery = input.source === "DELIVERY";
  if (delivery) requireOffice(actor);
  if (projectId) await assertFieldAccess(actor, projectId);
  else assert(jobName, "Type the job name.");
  if (delivery) assert(items.length || photos.length, "Take a picture or add items.");
  else assert(items.length, "Add at least one item.");
  assert(items.length <= 60, "At most 60 items per request.");
  assert(photos.length <= 5, "At most 5 photos.");
  assert(photos.every(isImage), "Photos only.");
  const pickup = input.source === "PICKUP" || delivery; // both are logged straight as received
  if (input.neededBy && !pickup) assert(input.neededBy >= addDays(today(), -1), "Needed-by date is in the past.");
  return tx(async (t) => {
    const p = projectId ? await loadProject(t, projectId) : null;
    if (p) assert(p.stage !== "CLOSED", "This job is closed. Call office.");
    const number = `MR-${String(await nextCounter(t, "mr")).padStart(4, "0")}`;
    const now = new Date();
    const mr = await t.materialRequest.create({
      data: {
        projectId, jobName: jobName ?? p?.name ?? null, number, source: input.source, requestedById: actor.id,
        neededBy: pickup ? null : input.neededBy, notes: input.notes, lines: { create: items },
        ...(pickup ? { status: "RECEIVED", receivedAt: now, receivedById: actor.id } : {}),
      },
    });
    await saveFiles(t, actor, mr.id, pickup ? "SLIP" : "PHOTO", photos);
    const job = p?.name ?? jobName!;
    const list = `${items.slice(0, 3).map((i) => `${i.quantity} ${i.unit} ${i.description}`).join(", ")}${items.length > 3 ? ` +${items.length - 3} more` : ""}`;
    const verb = delivery ? "logged an office delivery" : pickup ? "picked up" : "requested";
    await audit(t, actor, { action: delivery ? "materialRequest.delivery" : pickup ? "materialRequest.pickup" : "materialRequest.create", entityType: "MaterialRequest", entityId: mr.id, projectId: projectId ?? undefined, summary: `${number}: ${actor.name} ${verb} (${items.length} item(s), ${photos.length} photo(s)) for ${job}` });
    if (delivery) {
      await notifyRoles(t, MATERIAL_OFFICE_ROLES, { type: "material.delivery", title: `Delivery at office: ${job}`, body: `${actor.name}${items.length ? `: ${list}` : ""}`, link: "/materials?tab=arrivals", projectId: projectId ?? undefined }, actor.id);
    } else if (!pickup) {
      const when = input.neededBy ? ` · needed ${input.neededBy.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}` : "";
      await notifyRoles(t, MATERIAL_OFFICE_ROLES, { type: "material.request", title: `Material request: ${job}`, body: `${actor.name}: ${list}${when}`, link: "/materials", projectId: projectId ?? undefined }, actor.id);
    }
    return mr;
  });
}

/** Office: tag a request to a job (WO #), or untag it. */
export async function tagRequestJob(actor: Actor, id: string, projectId: string | null) {
  requireOffice(actor);
  return tx(async (t) => {
    const mr = await t.materialRequest.findUnique({ where: { id } });
    if (!mr) throw new NotFoundError("Material request");
    const p = projectId ? await loadProject(t, projectId) : null;
    await t.materialRequest.update({ where: { id }, data: { projectId: p?.id ?? null } });
    await audit(t, actor, { action: "materialRequest.tag", entityType: "MaterialRequest", entityId: id, projectId: p?.id, summary: p ? `${mr.number}: tagged to ${p.number} (${p.name})` : `${mr.number}: job tag removed` });
  });
}

/** File on a request: requester, office, or anyone on the tagged job. */
export async function readMaterialFile(actor: Actor, fileId: string) {
  const f = await materialFileFor(actor, fileId);
  return { file: f, data: await storage().get(f.storageKey) };
}

/** The photo / slip record, if this person may open it (the file itself is not read). */
export async function materialFileFor(actor: Actor, fileId: string) {
  const f = await prisma.materialRequestFile.findUnique({ where: { id: fileId }, include: { materialRequest: true } });
  if (!f) throw new NotFoundError("File");
  const mr = f.materialRequest;
  if (mr.requestedById !== actor.id && !isMaterialOffice(actor)) {
    if (!mr.projectId) throw new ForbiddenError();
    await assertFieldAccess(actor, mr.projectId);
  }
  return f;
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
    await audit(t, actor, { action: `materialRequest.${status.toLowerCase()}`, entityType: "MaterialRequest", entityId: id, projectId: mr.projectId ?? undefined, summary: `${mr.number}: ${step.word}${note?.trim() ? ` (${note.trim()})` : ""}` });
    await notifyUsers(t, [mr.requestedById], { type: "material.status", title: `Material ${step.word.toLowerCase()}: ${label(mr)}`, body: officeNote ?? undefined, link: `/field/materials`, projectId: mr.projectId ?? undefined }, actor.id);
  });
}

/** Guy (or office for him): got it on site. Packing slip photo(s) recommended. */
export async function receiveRequest(actor: Actor, id: string, slips: UploadFile[], note?: string) {
  const mr = await prisma.materialRequest.findUnique({ where: { id }, include: { project: true } });
  if (!mr) throw new NotFoundError("Material request");
  if (mr.requestedById !== actor.id && !isMaterialOffice(actor)) {
    if (!mr.projectId) throw new ForbiddenError();
    await assertFieldAccess(actor, mr.projectId);
  }
  assert(["REQUESTED", "ORDERED", "PROCESSED", "DELIVERED"].includes(mr.status), mr.status === "RECEIVED" ? "Already received." : "This request was cancelled.");
  assert(slips.length <= 5, "At most 5 photos.");
  return tx(async (t) => {
    await saveFiles(t, actor, mr.id, "SLIP", slips);
    const receivedNote = note?.trim() ? note.trim().slice(0, 1000) : null;
    await t.materialRequest.update({ where: { id }, data: { status: "RECEIVED", receivedAt: new Date(), receivedById: actor.id, receivedNote } });
    await audit(t, actor, { action: "materialRequest.received", entityType: "MaterialRequest", entityId: id, projectId: mr.projectId ?? undefined, summary: `${mr.number}: received by ${actor.name}${slips.length ? ` (${slips.length} packing slip photo${slips.length > 1 ? "s" : ""})` : ", no packing slip"}${receivedNote ? `: ${receivedNote}` : ""}` });
    if (receivedNote) await notifyRoles(t, MATERIAL_OFFICE_ROLES, { type: "material.received", title: `Material received with a note: ${label(mr)}`, body: `${actor.name}: ${receivedNote.slice(0, 160)}`, link: "/materials?tab=received", projectId: mr.projectId ?? undefined }, actor.id);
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
    await audit(t, actor, { action: "materialRequest.cancel", entityType: "MaterialRequest", entityId: id, projectId: mr.projectId ?? undefined, summary: `${mr.number}: cancelled by ${actor.name}` });
    if (office && mr.requestedById !== actor.id) await notifyUsers(t, [mr.requestedById], { type: "material.status", title: `Material request cancelled: ${label(mr)}`, link: "/field/materials", projectId: mr.projectId ?? undefined }, actor.id);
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

const fileUrl = (id: string) => `/api/material-files/${id}`;
const withFiles = <T extends { files: { id: string; kind: string }[] }>(rows: T[]) =>
  rows.map((r) => ({ ...r, photos: r.files.filter((f) => f.kind !== "SLIP").map((f) => fileUrl(f.id)), slips: r.files.filter((f) => f.kind === "SLIP").map((f) => fileUrl(f.id)) }));

export async function myRequests(actor: Actor, projectId?: string) {
  const rows = await prisma.materialRequest.findMany({
    where: { requestedById: actor.id, ...(projectId ? { projectId } : {}), OR: [{ status: { notIn: ["RECEIVED", "CANCELLED"] } }, { createdAt: { gte: addDays(today(), -30) } }] },
    include: { lines: true, files: { select: { id: true, kind: true } }, project: { select: { id: true, name: true, location: true } } },
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  return withFiles(rows);
}

export const OFFICE_TABS = ["pending", "processed", "delivered", "received", "arrivals", "used"] as const;
export type OfficeTab = (typeof OFFICE_TABS)[number];
const TAB_STATUS: Record<Exclude<OfficeTab, "used">, string[]> = { pending: ["REQUESTED"], processed: ["ORDERED", "PROCESSED"], delivered: ["DELIVERED"], received: ["RECEIVED"], arrivals: ["RECEIVED"] };

export async function officeRequests(actor: Actor, tab: Exclude<OfficeTab, "used">, opts: { from?: Date; to?: Date; projectId?: string; untagged?: boolean } = {}) {
  requireOffice(actor);
  const rows = await prisma.materialRequest.findMany({
    where: {
      status: { in: TAB_STATUS[tab] as never },
      ...(opts.projectId ? { projectId: opts.projectId } : opts.untagged ? { projectId: null } : {}),
      ...(tab === "arrivals" ? { source: "DELIVERY" } : tab === "received" ? { source: { not: "DELIVERY" } } : {}),
      ...(tab === "received" || tab === "arrivals" ? { receivedAt: { gte: opts.from ?? addDays(today(), -30), ...(opts.to ? { lt: addDays(opts.to, 1) } : {}) } } : {}),
    },
    include: { lines: true, files: { select: { id: true, kind: true } }, project: { select: { id: true, name: true, number: true, location: true, siteContactName: true, client: { select: { name: true } } } } },
    orderBy: tab === "pending" ? [{ neededBy: "asc" }, { createdAt: "asc" }] : [{ createdAt: "desc" }],
    take: 300,
  });
  const ids = [...new Set(rows.flatMap((r) => [r.requestedById, r.processedById, r.deliveredById, r.receivedById].filter(Boolean) as string[]))];
  const users = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return withFiles(rows).map((r) => ({ ...r, requestedBy: users.get(r.requestedById) ?? "?", who: (id: string | null) => (id ? users.get(id) ?? "?" : null) }));
}

export async function officeCounts(actor: Actor) {
  if (!isMaterialOffice(actor)) return { pending: 0, processed: 0, delivered: 0, arrivals: 0 };
  const arrivals = await prisma.materialRequest.count({ where: { source: "DELIVERY", projectId: null } });
  const g = await prisma.materialRequest.groupBy({ by: ["status"], where: { status: { in: ["REQUESTED", "ORDERED", "PROCESSED", "DELIVERED"] } }, _count: true });
  const n = (s: string[]) => g.filter((x) => s.includes(x.status)).reduce((a, x) => a + x._count, 0);
  return { pending: n(["REQUESTED"]), processed: n(["ORDERED", "PROCESSED"]), delivered: n(["DELIVERED"]), arrivals };
}

export async function pendingMaterialCount(role: Role) {
  if (isFieldOnly(role)) return 0;
  // New requests + office deliveries not tagged to a job yet
  return prisma.materialRequest.count({ where: { OR: [{ status: "REQUESTED" }, { source: "DELIVERY", projectId: null }] } });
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
