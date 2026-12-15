import { prisma } from "@/lib/db";
import { emailReady, sendEmail } from "@/lib/messaging";
import { getSetting } from "@/lib/settings";
import { brandedEmail, logoAttachment } from "@/lib/emailTemplate";
import { isFieldOnly } from "@/lib/rbac";
import { today } from "@/lib/dates";
import { dayStart } from "@/services/clockStatus";

const WORK_ORDER = ["workorder.request", "servicecall.lead"];
const SCHEDULE = ["schedule.changed", "schedule.assigned", "job.assigned"];

/**
 * Email the bell notifications people haven't opened: one email per person per run, listing
 * everything unread for longer than the set delay. Each notification is emailed at most once,
 * and only within 3 days of being created (so switching this on doesn't send a backlog).
 */
export async function emailUnreadNotifications(now = new Date()) {
  if (!emailReady()) return 0;
  const [crew, office, after, wo, sched, rest, maxPerDay] = await Promise.all([
    getSetting("email.remindCrew"), getSetting("email.remindOffice"), getSetting("email.remindAfterMinutes"),
    getSetting("email.sendWorkOrders"), getSetting("email.sendSchedule"), getSetting("email.sendEverythingElse"), getSetting("email.maxPerDay"),
  ]);
  if (!crew && !office) return 0;
  const wanted = (type: string) => WORK_ORDER.includes(type) ? !!wo : SCHEDULE.includes(type) ? !!sched : !!rest;
  const cutoff = new Date(now.getTime() - Math.max(0, Number(after) || 0) * 60_000);
  const since = new Date(now.getTime() - 3 * 86_400_000);
  const rows = await prisma.notification.findMany({
    where: { readAt: null, emailedAt: null, createdAt: { gte: since, lte: cutoff }, user: { active: true, email: { not: { endsWith: "@removed.invalid" } } } },
    include: { user: { select: { id: true, name: true, email: true, role: true } } },
    orderBy: { createdAt: "asc" },
  });
  const byUser = new Map<string, typeof rows>();
  for (const n of rows) {
    const field = isFieldOnly(n.user.role);
    if (field ? !crew : !office) continue;
    if (!wanted(n.type)) continue;
    byUser.set(n.userId, [...(byUser.get(n.userId) ?? []), n]);
  }
  if (!byUser.size) return 0;
  const [company, address, phone, companyEmail] = await Promise.all([getSetting("company.name"), getSetting("company.address"), getSetting("company.phone"), getSetting("company.email")]);
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  // Daily cap: count this person's emails since midnight (one email = one emailedAt time).
  const midnight = dayStart(today());
  const earlier = await prisma.notification.groupBy({ by: ["userId", "emailedAt"], where: { userId: { in: [...byUser.keys()] }, emailedAt: { gte: midnight } } });
  const used = new Map<string, number>();
  for (const e of earlier) used.set(e.userId, (used.get(e.userId) ?? 0) + 1);
  let sent = 0;
  for (const list of byUser.values()) {
    const u = list[0].user;
    if ((used.get(u.id) ?? 0) >= Math.max(0, Number(maxPerDay) || 0)) continue; // held back; goes in tomorrow's email if still unread
    const field = isFieldOnly(u.role);
    const items = list.map((n) => `• ${n.title}${n.body ? `\n  ${n.body}` : ""}`).join("\n\n");
    const one = list.length === 1 ? list[0] : null;
    const link = base + (one?.link ?? (field ? "/field" : "/notifications"));
    const text = `Hi ${u.name.split(" ")[0]},\n\n${list.length === 1 ? "You have a reminder in the app:" : `You have ${list.length} reminders in the app:`}\n\n${items}\n\n${link}`;
    const subject = one ? `Reminder: ${one.title}` : `${list.length} reminders from ${company}`;
    const html = brandedEmail({
      heading: one ? "Reminder" : `${list.length} reminders`, text, link, button: "Open in the app",
      company: { name: String(company), address: String(address), phone: String(phone), email: String(companyEmail) },
      why: `Automatic reminder from the ${company} app. Please don't reply to this email. Open the app to see the details.`,
    });
    const r = await sendEmail(u.email, subject, text, { html, attachments: [logoAttachment()] });
    if (!r.sent) continue;
    await prisma.notification.updateMany({ where: { id: { in: list.map((n) => n.id) } }, data: { emailedAt: now } });
    sent++;
  }
  return sent;
}
