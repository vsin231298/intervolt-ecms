import { z } from "zod";
import type { Role } from "@prisma/client";
import { prisma, tx } from "@/lib/db";
import { requirePerm, type Actor } from "@/lib/actor";
import { audit } from "@/lib/audit";
import { can } from "@/lib/rbac";
import { NotFoundError, UserError, assert } from "@/lib/errors";
import { addDays, today } from "@/lib/dates";
import { zDate, zOptText, zText } from "@/lib/forms";
import { notifyRoles, notifyUsers } from "@/lib/notify";
import { storage } from "@/lib/storage";
import { readVersionForDownload, storeFile, type UploadFile } from "./documents";
import { cleanRel, mimeFor, resolveInside } from "@/lib/sharepoint";
import fs from "fs/promises";
import path from "path";

const day = (d: Date) => d.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const span = (a: Date, b: Date) => (a.getTime() === b.getTime() ? day(a) : `${day(a)} – ${day(b)}`);
const dayCount = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
const hhmm = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().regex(/^\d{1,2}:\d{2}$/, "Enter a time like 09:00").optional());

// ─────────────── Time off ───────────────

export const timeOffSchema = z.object({
  startDate: zDate,
  endDate: zDate.optional(),
  partial: z.boolean().default(false),
  startTime: hhmm,
  endTime: hhmm,
  reason: zOptText(500),
});

function normalize(input: z.infer<typeof timeOffSchema>) {
  const end = input.partial ? input.startDate : (input.endDate ?? input.startDate);
  if (end < input.startDate) throw new UserError("End date is before start date.");
  if (dayCount(input.startDate, end) > 60) throw new UserError("At most 60 days at a time.");
  if (input.partial) {
    assert(input.startTime && input.endTime, "Enter the hours for a partial day.");
    assert(input.startTime! < input.endTime!.padStart(5, "0") || input.startTime!.padStart(5, "0") < input.endTime!.padStart(5, "0"), "End time must be after start time.");
  }
  return { startDate: input.startDate, endDate: end, startTime: input.partial ? input.startTime! : null, endTime: input.partial ? input.endTime! : null, reason: input.reason ?? null };
}

export function describeTimeOff(o: { startDate: Date; endDate: Date; startTime: string | null; endTime: string | null }) {
  if (o.startTime) return `${day(o.startDate)}, ${o.startTime}–${o.endTime}`;
  const n = dayCount(o.startDate, o.endDate);
  return `${span(o.startDate, o.endDate)} (${n} day${n === 1 ? "" : "s"})`;
}

/** Field staff ask for days off. The office is notified. */
export async function requestTimeOff(actor: Actor, input: z.infer<typeof timeOffSchema>) {
  requirePerm(actor, "field.use");
  const data = normalize(input);
  assert(data.startDate >= today(), "Pick today or a later day.");
  return tx(async (t) => {
    const w = await t.worker.findUnique({ where: { userId: actor.id } });
    assert(w && w.active, "Login not linked to an employee. Call office.");
    const overlap = await t.timeOff.findFirst({ where: { workerId: w.id, status: { in: ["PENDING", "APPROVED"] }, startDate: { lte: data.endDate }, endDate: { gte: data.startDate } } });
    assert(!overlap, "You already asked for some of these days.");
    const o = await t.timeOff.create({ data: { ...data, workerId: w.id, requestedById: actor.id } });
    await audit(t, actor, { action: "timeoff.request", entityType: "TimeOff", entityId: o.id, summary: `${w.name} asked for time off ${describeTimeOff(o)}` });
    await notifyRoles(t, ["ADMIN", "PROJECT_MANAGER"], { type: "timeoff.request", title: `Time-off request: ${w.name}`, body: `${describeTimeOff(o)}${data.reason ? ` · ${data.reason}` : ""}`, link: "/schedule?view=timeoff" }, actor.id);
    return o;
  });
}

export async function cancelTimeOff(actor: Actor, id: string) {
  requirePerm(actor, "field.use");
  return tx(async (t) => {
    const o = await t.timeOff.findUnique({ where: { id }, include: { worker: true } });
    if (!o || o.worker.userId !== actor.id) throw new NotFoundError("Request");
    assert(o.status === "PENDING", "Only a waiting request can be cancelled. Call office.");
    await t.timeOff.update({ where: { id }, data: { status: "CANCELLED" } });
    await audit(t, actor, { action: "timeoff.cancel", entityType: "TimeOff", entityId: id, summary: `${o.worker.name} cancelled time-off request ${describeTimeOff(o)}` });
  });
}

/** Office: approve or decline. The person gets an alert either way. */
export async function decideTimeOff(actor: Actor, id: string, approve: boolean, note?: string) {
  requirePerm(actor, "labour.schedule");
  return tx(async (t) => {
    const o = await t.timeOff.findUnique({ where: { id }, include: { worker: true } });
    if (!o) throw new NotFoundError("Request");
    assert(o.status === "PENDING", "Already answered.");
    const status = approve ? "APPROVED" : "DECLINED";
    await t.timeOff.update({ where: { id }, data: { status, decidedById: actor.id, decidedAt: new Date(), decisionNote: note?.trim() || null } });
    await audit(t, actor, { action: approve ? "timeoff.approve" : "timeoff.decline", entityType: "TimeOff", entityId: id, summary: `${o.worker.name} time off ${describeTimeOff(o)} ${approve ? "approved" : "declined"}` });
    if (o.worker.userId) await notifyUsers(t, [o.worker.userId], { type: "timeoff.decided", title: `Time off ${approve ? "approved" : "declined"}: ${describeTimeOff(o)}`, body: note?.trim() || undefined, link: "/time-off" }, actor.id);
  });
}

/** Office books time off for someone directly (approved). */
export async function addTimeOff(actor: Actor, workerId: string, input: z.infer<typeof timeOffSchema>) {
  requirePerm(actor, "labour.schedule");
  const data = normalize(input);
  return tx(async (t) => {
    const w = await t.worker.findUnique({ where: { id: workerId } });
    assert(w, "Pick an employee.");
    const o = await t.timeOff.create({ data: { ...data, workerId, requestedById: actor.id, status: "APPROVED", decidedById: actor.id, decidedAt: new Date() } });
    await audit(t, actor, { action: "timeoff.add", entityType: "TimeOff", entityId: o.id, summary: `Time off added for ${w.name}: ${describeTimeOff(o)}` });
    if (w.userId) await notifyUsers(t, [w.userId], { type: "timeoff.decided", title: `Time off booked: ${describeTimeOff(o)}`, body: data.reason ?? undefined, link: "/time-off" }, actor.id);
    return o;
  });
}

/** Shifts that clash with a time-off request (shown to the office next to the request). */
export async function clashes(workerId: string, start: Date, end: Date) {
  return prisma.labourAssignment.findMany({ where: { workerId, date: { gte: start, lte: end } }, include: { project: { select: { number: true, name: true } } }, orderBy: { date: "asc" } });
}

// ─────────────── Announcements ───────────────

export const AUDIENCES = { EVERYONE: "Everyone", FIELD: "Field staff", OFFICE: "Office staff", PEOPLE: "Pick people" } as const;
export const announcementSchema = z.object({
  title: zText(200).pipe(z.string().min(2, "Add a title")),
  body: zText(5000).pipe(z.string().min(2, "Write the message")),
  audience: z.enum(["EVERYONE", "FIELD", "OFFICE", "PEOPLE"]),
  userIds: z.array(z.string()).max(500).default([]),
});

const FIELD_ROLES: Role[] = ["ELECTRICIAN", "SITE_SUPERVISOR"];

export async function sendAnnouncement(actor: Actor, input: z.infer<typeof announcementSchema>) {
  requirePerm(actor, "labour.schedule");
  return tx(async (t) => {
    const users = await t.user.findMany({
      where: {
        active: true,
        ...(input.audience === "FIELD" ? { role: { in: FIELD_ROLES } } : input.audience === "OFFICE" ? { role: { notIn: FIELD_ROLES } } : input.audience === "PEOPLE" ? { id: { in: input.userIds } } : {}),
      },
      select: { id: true },
    });
    const ids = users.map((u) => u.id).filter((id) => id !== actor.id);
    assert(ids.length, "Pick at least one person.");
    const audience = input.audience === "PEOPLE" ? `${ids.length} ${ids.length === 1 ? "person" : "people"}` : AUDIENCES[input.audience];
    const a = await t.announcement.create({ data: { title: input.title, body: input.body, authorId: actor.id, audience, recipients: { create: ids.map((userId) => ({ userId })) } } });
    await notifyUsers(t, ids, { type: "announcement", title: `📢 ${input.title}`, body: input.body.slice(0, 200), link: `/announcements/${a.id}` }, actor.id);
    await audit(t, actor, { action: "announcement.send", entityType: "Announcement", entityId: a.id, summary: `Announcement "${input.title}" sent to ${audience}` });
    return a;
  });
}

/** Announcements sent to me (and, for senders, ones I sent). */
export async function myAnnouncements(actor: Actor) {
  const sender = can(actor.role, "labour.schedule");
  return prisma.announcement.findMany({
    where: sender ? { OR: [{ recipients: { some: { userId: actor.id } } }, { authorId: actor.id }] } : { recipients: { some: { userId: actor.id } } },
    include: { recipients: { select: { userId: true, readAt: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

export async function openAnnouncement(actor: Actor, id: string) {
  const a = await prisma.announcement.findUnique({ where: { id }, include: { recipients: true } });
  const mine = a?.recipients.find((r) => r.userId === actor.id);
  if (!a || (!mine && a.authorId !== actor.id && !can(actor.role, "labour.schedule"))) throw new NotFoundError("Announcement");
  if (mine && !mine.readAt) await prisma.announcementRecipient.update({ where: { announcementId_userId: { announcementId: id, userId: actor.id } }, data: { readAt: new Date() } });
  return a;
}

export async function unreadAnnouncements(userId: string) {
  return prisma.announcementRecipient.count({ where: { userId, readAt: null } });
}

// ─────────────── Messages ───────────────

/** Open the private chat with someone (creating it the first time), or a new group chat. */
export async function startConversation(actor: Actor, userIds: string[], title?: string) {
  const others = [...new Set(userIds.filter((id) => id && id !== actor.id))];
  assert(others.length, "Pick who to message.");
  assert(others.length <= 50, "At most 50 people.");
  const found = await prisma.user.count({ where: { id: { in: others }, active: true } });
  assert(found === others.length, "Pick people from the list.");
  if (others.length === 1) {
    const existing = await prisma.conversation.findFirst({
      where: { title: null, members: { every: { userId: { in: [actor.id, others[0]] } } }, AND: [{ members: { some: { userId: actor.id } } }, { members: { some: { userId: others[0] } } }] },
    });
    if (existing) return existing;
  } else assert(title?.trim(), "Name the group.");
  return prisma.conversation.create({
    data: { title: others.length > 1 ? title!.trim().slice(0, 100) : null, createdById: actor.id, members: { create: [actor.id, ...others].map((userId) => ({ userId, lastReadAt: userId === actor.id ? new Date() : null })) } },
  });
}

async function memberOf(actor: Actor, conversationId: string) {
  const m = await prisma.conversationMember.findUnique({ where: { conversationId_userId: { conversationId, userId: actor.id } } });
  if (!m) throw new NotFoundError("Conversation");
  return m;
}

export const MAX_CHAT_FILES = 10;
const isImage = (f: { name: string; type: string }) => f.type.startsWith("image/") || /\.(jpe?g|png|gif|webp|heic|bmp)$/i.test(f.name);
/** Short preview text for a message: its text, or what was attached. */
export function messagePreview(body: string, files: { fileName: string; mimeType: string }[]) {
  if (body) return body;
  if (!files.length) return "";
  const photos = files.filter((f) => isImage({ name: f.fileName, type: f.mimeType })).length;
  if (photos === files.length) return photos === 1 ? "📷 Photo" : `📷 ${photos} photos`;
  return files.length === 1 ? `📎 ${files[0].fileName}` : `📎 ${files.length} files`;
}

export async function sendMessage(actor: Actor, conversationId: string, text: string, files: UploadFile[] = []) {
  await memberOf(actor, conversationId);
  const body = text.trim();
  assert(body.length || files.length, "Write a message or attach something.");
  assert(body.length <= 5000, "Message is too long.");
  assert(files.length <= MAX_CHAT_FILES, `Send at most ${MAX_CHAT_FILES} files at a time.`);
  // Store files first (outside the transaction); a failed send just leaves unreferenced files.
  const stored: StoredFile[] = [];
  for (const f of files) {
    const { key } = await storeFile(f);
    stored.push({ fileName: f.name.slice(-200), mimeType: f.type || "application/octet-stream", size: f.data.length, storageKey: key });
  }
  return postMessage(actor, conversationId, body, stored);
}

type StoredFile = { fileName: string; mimeType: string; size: number; storageKey: string };

/** Save a message with already-stored files and give the other members one unread alert. */
async function postMessage(actor: Actor, conversationId: string, body: string, stored: StoredFile[]) {
  return tx(async (t) => {
    const now = new Date();
    const m = await t.message.create({ data: { conversationId, authorId: actor.id, body, attachments: { create: stored } } });
    const preview = messagePreview(body, stored);
    await t.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: now } });
    await t.conversationMember.update({ where: { conversationId_userId: { conversationId, userId: actor.id } }, data: { lastReadAt: now } });
    // One unread alert per chat: don't pile up a bell alert for every message.
    const members = await t.conversationMember.findMany({ where: { conversationId, userId: { not: actor.id } } });
    const conv = await t.conversation.findUnique({ where: { id: conversationId } });
    for (const mem of members) {
      const key = `msg:${conversationId}:${mem.userId}`;
      const n = { type: "message", title: conv?.title ? `${conv.title}: new message` : `Message from ${actor.name}`, body: `${actor.name}: ${preview.slice(0, 160)}`, link: `/messages/${conversationId}` };
      await t.notification.upsert({ where: { userId_dedupeKey: { userId: mem.userId, dedupeKey: key } }, create: { ...n, userId: mem.userId, dedupeKey: key }, update: { ...n, readAt: null, createdAt: now } });
    }
    return m;
  });
}

export async function myConversations(actor: Actor) {
  const convs = await prisma.conversation.findMany({
    where: { members: { some: { userId: actor.id } } },
    include: { members: true, messages: { orderBy: { createdAt: "desc" }, take: 1, include: { attachments: { select: { fileName: true, mimeType: true } } } } },
    orderBy: { lastMessageAt: "desc" },
    take: 100,
  });
  const ids = convs.flatMap((c) => c.members.map((m) => m.userId));
  const [names, seen] = await Promise.all([userNames(ids), userSeen(ids)]);
  return convs.map((c) => {
    const me = c.members.find((m) => m.userId === actor.id)!;
    const last = c.messages[0];
    const others = c.members.filter((m) => m.userId !== actor.id);
    const seenByAll = !!last && others.length > 0 && others.every((m) => m.lastReadAt && m.lastReadAt >= last.createdAt);
    return {
      online: others.some((m) => presence(seen.get(m.userId)).online),
      lastStatus: last && last.authorId === actor.id ? (seenByAll ? "Seen" : "Sent") : null,
      id: c.id,
      name: c.title ?? c.members.filter((m) => m.userId !== actor.id).map((m) => names.get(m.userId) ?? "Removed user").join(", "),
      group: !!c.title,
      last: last ? { text: messagePreview(last.body, last.attachments), at: last.createdAt, mine: last.authorId === actor.id } : null,
      unread: !!last && last.authorId !== actor.id && (!me.lastReadAt || me.lastReadAt < last.createdAt),
    };
  });
}

export async function openConversation(actor: Actor, id: string) {
  await memberOf(actor, id);
  const c = await prisma.conversation.findUnique({ where: { id }, include: { members: true, messages: { orderBy: { createdAt: "asc" }, take: 500, include: { attachments: { orderBy: { createdAt: "asc" } } } } } });
  if (!c) throw new NotFoundError("Conversation");
  const now = new Date();
  await prisma.conversationMember.update({ where: { conversationId_userId: { conversationId: id, userId: actor.id } }, data: { lastReadAt: now } });
  await prisma.notification.updateMany({ where: { userId: actor.id, dedupeKey: `msg:${id}:${actor.id}`, readAt: null }, data: { readAt: now } });
  const [names, seen] = await Promise.all([userNames(c.members.map((m) => m.userId)), userSeen(c.members.map((m) => m.userId))]);
  const others = c.members.filter((m) => m.userId !== actor.id);
  /** For my message: who has read it (opened the chat after it was sent). */
  const readers = (m: { createdAt: Date }) => others.filter((o) => o.lastReadAt && o.lastReadAt >= m.createdAt).map((o) => o.userId);
  const status = others.length === 1 ? presence(seen.get(others[0].userId)) : { online: others.some((o) => presence(seen.get(o.userId)).online), label: `${others.filter((o) => presence(seen.get(o.userId)).online).length} of ${others.length} online` };
  return { ...c, names, readers, others: others.length, status, title: c.title ?? c.members.filter((m) => m.userId !== actor.id).map((m) => names.get(m.userId) ?? "Removed user").join(", ") };
}

export async function unreadConversations(userId: string) {
  const mine = await prisma.conversationMember.findMany({ where: { userId }, include: { conversation: { select: { lastMessageAt: true, messages: { orderBy: { createdAt: "desc" }, take: 1, select: { authorId: true } } } } } });
  return mine.filter((m) => m.conversation.messages[0] && m.conversation.messages[0].authorId !== userId && (!m.lastReadAt || m.lastReadAt < m.conversation.lastMessageAt)).length;
}

/** People you can message, with their trade and this week's jobs (like a team directory). */
export async function messageDirectory(actor: Actor) {
  const t0 = today();
  const users = await prisma.user.findMany({ where: { active: true, id: { not: actor.id } }, select: { id: true, name: true, role: true, worker: { select: { trade: true, assignments: { where: { date: { gte: t0, lte: addDays(t0, 6) }, publishedAt: { not: null } }, select: { project: { select: { location: true, name: true } } } } } } }, orderBy: { name: "asc" } });
  return users.map((u) => ({ id: u.id, name: u.name, role: u.role, trade: u.worker?.trade ?? null, sites: [...new Set(u.worker?.assignments.map((a) => a.project.location ?? a.project.name) ?? [])].join(", ") }));
}

/** Online = app open in the last 2 minutes. */
export const ONLINE_MS = 2 * 60_000;
export function presence(lastSeenAt: Date | null | undefined, now = Date.now()) {
  if (!lastSeenAt) return { online: false, label: "Not seen yet" };
  const ago = now - lastSeenAt.getTime();
  if (ago < ONLINE_MS) return { online: true, label: "Online" };
  const min = Math.round(ago / 60_000);
  if (min < 60) return { online: false, label: `Last seen ${min} min ago` };
  const h = Math.round(min / 60);
  if (h < 24) return { online: false, label: `Last seen ${h} h ago` };
  return { online: false, label: `Last seen ${lastSeenAt.toLocaleDateString("en-CA", { timeZone: process.env.APP_TIMEZONE || "America/Toronto", month: "short", day: "numeric" })}` };
}

async function userSeen(ids: string[]) {
  const us = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, lastSeenAt: true } });
  return new Map(us.map((u) => [u.id, u.lastSeenAt]));
}

async function userNames(ids: string[]) {
  const us = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(us.map((u) => [u.id, u.name]));
}

/** A chat attachment, only for members of that chat. */
export async function readMessageAttachment(actor: Actor, id: string) {
  const a = await messageAttachmentFor(actor, id);
  return { attachment: a, data: await storage().get(a.storageKey) };
}

/** The attachment record, if this person is in that chat (the file itself is not read). */
export async function messageAttachmentFor(actor: Actor, id: string) {
  const a = await prisma.messageAttachment.findUnique({ where: { id }, include: { message: { select: { conversationId: true } } } });
  if (!a) throw new NotFoundError("File");
  await memberOf(actor, a.message.conversationId);
  return a;
}

// ─────────────── Send a document to people ───────────────

/** What to send: a document in the app (its current file) or a file from the P: drive. */
export type DocumentSource = { versionId: string } | { path: string };

async function loadSource(actor: Actor, source: DocumentSource) {
  if ("versionId" in source) {
    // Same check as opening the file: you can only send what you can open.
    const { version, data } = await readVersionForDownload(actor, source.versionId);
    // Name the file after the document ("E-101 Lighting plan.pdf"), not just what was uploaded.
    const ext = path.extname(version.fileName);
    const title = version.document.title.replace(/[\\/:*?"<>|]+/g, " ").trim();
    const fileName = title && title.toLowerCase() !== path.basename(version.fileName, ext).toLowerCase() && title.toLowerCase() !== version.fileName.toLowerCase() ? `${title}${ext}` : version.fileName;
    return { fileName, mimeType: version.mimeType, data, label: version.document.title };
  }
  requirePerm(actor, "documents.view");
  const rel = cleanRel(source.path);
  assert(rel, "Pick a file.");
  let data: Buffer;
  try {
    data = await fs.readFile(await resolveInside(rel));
  } catch {
    throw new UserError("Couldn't read that file from the server. Check the office PC is connected to the P: drive server.");
  }
  const name = path.basename(rel);
  return { fileName: name, mimeType: mimeFor(name), data, label: name };
}

/**
 * Send a document to any people you pick. Each person gets it in their private chat with you,
 * so they can open it on their phone (whatever job they are on) and reply about it.
 */
export async function sendDocumentToPeople(actor: Actor, source: DocumentSource, userIds: string[], note = "") {
  const ids = [...new Set(userIds.filter((id) => id && id !== actor.id))];
  assert(ids.length, "Pick who to send it to.");
  assert(ids.length <= 200, "At most 200 people at a time.");
  const text = note.trim();
  assert(text.length <= 2000, "Note is too long.");
  const found = await prisma.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true, name: true } });
  assert(found.length === ids.length, "Pick people from the list.");
  const doc = await loadSource(actor, source);
  // One stored copy; every recipient's chat points at it.
  const f: UploadFile = { name: doc.fileName, type: doc.mimeType, data: doc.data };
  const { key } = await storeFile(f);
  const stored: StoredFile = { fileName: f.name.slice(-200), mimeType: f.type || "application/octet-stream", size: f.data.length, storageKey: key };
  for (const id of ids) {
    const c = await startConversation(actor, [id]);
    await postMessage(actor, c.id, text, [stored]);
  }
  await tx((t) => audit(t, actor, {
    action: "document.send",
    entityType: "versionId" in source ? "DocumentVersion" : "ProjectFile",
    entityId: "versionId" in source ? source.versionId : cleanRel(source.path).slice(0, 190),
    summary: `Sent "${doc.label}" to ${found.length === 1 ? found[0].name : `${found.length} people`}`,
  }));
  return { sent: found.length, names: found.map((u) => u.name), fileName: doc.fileName };
}

/** Files people sent to me in chats, newest first (my "Documents" on the phone). */
export async function documentsSentToMe(actor: Actor) {
  const rows = await prisma.messageAttachment.findMany({
    where: { message: { authorId: { not: actor.id }, conversation: { members: { some: { userId: actor.id } } } } },
    include: { message: { select: { authorId: true, body: true, createdAt: true, conversationId: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const names = await userNames(rows.map((r) => r.message.authorId));
  return rows.map((r) => ({ id: r.id, fileName: r.fileName, mimeType: r.mimeType, size: r.size, at: r.message.createdAt, note: r.message.body, from: names.get(r.message.authorId) ?? "Removed user", conversationId: r.message.conversationId }));
}
