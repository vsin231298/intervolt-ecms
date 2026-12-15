/**
 * Forgot your password and no other admin can send you a link? Run on the office PC:
 *   docker compose exec app npx tsx scripts/reset-password.ts you@example.com
 * It prints a one-time "set a new password" link (valid 7 days). Open it and pick a new password.
 */
import { prisma } from "../src/lib/db";
import { newInviteToken } from "../src/lib/inviteLinks";

async function main() {
  const email = (process.argv[2] ?? "").trim().toLowerCase();
  if (!email) throw new Error("Usage: npx tsx scripts/reset-password.ts you@example.com");
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`No user with the email ${email}`);
  if (!user.active) await prisma.user.update({ where: { id: user.id }, data: { active: true } });
  const token = await newInviteToken(prisma, user.id);
  await prisma.auditLog.create({ data: { userId: user.id, action: "user.password.link", entityType: "User", entityId: user.id, summary: `Set-password link made from the server command line for ${email}` } });
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  console.log(`\nOpen this link to set a new password for ${user.name} (${email}):\n\n  ${base}/join/${token}\n\nIt works once and expires in 7 days.\n`);
}
main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e.message ?? e); await prisma.$disconnect(); process.exit(1); });
