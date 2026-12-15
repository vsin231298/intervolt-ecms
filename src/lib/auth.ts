import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import type { Actor } from "./actor";
import { can, isFieldOnly, type Permission } from "./rbac";
import { cache } from "react";
import { hashInviteToken } from "./inviteLinks";
import { notifyRoles } from "./notify";
export { INVITE_DAYS } from "./inviteLinks";

const COOKIE = "iv_session";
const SESSION_DAYS = 14;
const MAX_FAILS = 6;
const FAIL_WINDOW_MIN = 15;

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function login(email: string, password: string): Promise<{ ok: true; fieldOnly: boolean } | { ok: false; error: string }> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const normalized = email.trim().toLowerCase();
  const since = new Date(Date.now() - FAIL_WINDOW_MIN * 60_000);
  const fails = await prisma.loginAttempt.count({ where: { email: normalized, success: false, createdAt: { gte: since } } });
  if (fails >= MAX_FAILS) {
    return { ok: false, error: `Too many failed attempts. Try again in ${FAIL_WINDOW_MIN} minutes.` };
  }
  const user = await prisma.user.findUnique({ where: { email: normalized } });
  const valid = user && user.active && (await bcrypt.compare(password, user.passwordHash));
  await prisma.loginAttempt.create({ data: { email: normalized, ip, success: !!valid } });
  if (!valid || !user) return { ok: false, error: "Incorrect email or password." };

  await startSession(user.id, ip, h.get("user-agent"));
  return { ok: true, fieldOnly: isFieldOnly(user.role) };
}

async function startSession(userId: string, ip: string | null, userAgent: string | null) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await prisma.session.create({ data: { id: hashToken(token), userId, expiresAt, ip, userAgent: userAgent?.slice(0, 250) ?? null } });
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    // Secure cookies whenever the app is served over HTTPS (APP_URL), so a plain-HTTP first test on a LAN still works.
    secure: (process.env.APP_URL ?? "").startsWith("https://") && process.env.INSECURE_COOKIES !== "1",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

// ─────────────── Set-your-own-password links ───────────────

/** Who a link is for, or null when it is unknown, used or expired. */
export async function inviteFor(token: string) {
  const link = await prisma.inviteLink.findUnique({ where: { tokenHash: hashInviteToken(token) }, include: { user: { select: { id: true, name: true, email: true, active: true, role: true } } } });
  if (!link || link.usedAt || link.expiresAt < new Date() || !link.user.active) return null;
  return link;
}

/** Set the password from a link, use the link up, sign out other devices and sign in here. */
export async function acceptInvite(token: string, passwordHash: string) {
  const link = await inviteFor(token);
  if (!link) return null;
  const used = await prisma.inviteLink.updateMany({ where: { id: link.id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count !== 1) return null;
  await prisma.user.update({ where: { id: link.userId }, data: { passwordHash } });
  await prisma.session.deleteMany({ where: { userId: link.userId } });
  await prisma.auditLog.create({ data: { userId: link.userId, action: "user.password.set", entityType: "User", entityId: link.userId, summary: `${link.user.email} set their own password from an invite link` } });
  await notifyRoles(prisma, ["ADMIN"], { type: "user.joined", title: `${link.user.name} joined the app`, body: `${link.user.email} created their password and can now sign in.`, link: "/admin/users", dedupeKey: `joined:${link.id}` }, link.userId).catch(() => undefined);
  const h = await headers();
  await startSession(link.userId, h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, h.get("user-agent"));
  return { fieldOnly: isFieldOnly(link.user.role) };
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { id: hashToken(token) } });
  jar.delete(COOKIE);
}

export const currentUser = cache(async (): Promise<Actor | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({ where: { id: hashToken(token) }, include: { user: true } });
  if (!session || session.expiresAt < new Date() || !session.user.active) return null;
  const u = session.user;
  // "Online" in Messages: note activity at most once a minute.
  if (!u.lastSeenAt || Date.now() - u.lastSeenAt.getTime() > 60_000) {
    await prisma.user.update({ where: { id: u.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
  }
  return { id: u.id, name: u.name, email: u.email, role: u.role };
});

/** For pages: redirect to login when signed out, or show 403 when lacking permission. */
export async function requireUser(perm?: Permission): Promise<Actor> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (perm && !can(user.role, perm)) redirect("/forbidden");
  return user;
}

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 12);
}
