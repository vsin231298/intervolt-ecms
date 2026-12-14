import crypto from "crypto";
import type { Tx } from "./db";

/** One-time "create your own password" links. Only a sha256 of the token is stored. */
export const hashInviteToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export const INVITE_DAYS = 7;

/** Make a one-time link token for a user (older unused links for them stop working). */
export async function newInviteToken(t: Pick<Tx, "inviteLink">, userId: string) {
  await t.inviteLink.deleteMany({ where: { userId, usedAt: null } });
  const token = crypto.randomBytes(24).toString("base64url");
  await t.inviteLink.create({ data: { userId, tokenHash: hashInviteToken(token), expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) } });
  return token;
}

