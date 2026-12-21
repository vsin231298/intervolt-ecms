import { cookies } from "next/headers";
import { requirePerm, type Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { today } from "@/lib/dates";
import { UserError } from "@/lib/errors";
import { can } from "@/lib/rbac";
import { HOLIDAY_DEFAULTS, holidayOn, holidaySchema, parseHolidays, type Holiday } from "@/lib/holidays";
import { saveSettings } from "./admin";

export const PREVIEW_COOKIE = "holiday_preview";

export async function holidaySettings(): Promise<{ enabled: boolean; list: Holiday[] }> {
  const rows = await prisma.setting.findMany({ where: { key: { in: ["holiday.enabled", "holiday.list"] } } });
  const saved = new Map(rows.map((r) => [r.key, r.value]));
  return { enabled: saved.get("holiday.enabled") !== false, list: saved.has("holiday.list") ? parseHolidays(saved.get("holiday.list")) : HOLIDAY_DEFAULTS };
}

/** Today's theme. An admin who pressed Preview sees that one instead; nobody else does. */
export async function activeHoliday(user?: Pick<Actor, "role">): Promise<{ theme: Holiday; preview: boolean } | { theme: null; preview: false }> {
  const { enabled, list } = await holidaySettings();
  if (user && can(user.role, "admin.settings")) {
    const id = (await cookies()).get(PREVIEW_COOKIE)?.value;
    const theme = id ? list.find((h) => h.id === id) : undefined;
    if (theme) return { theme, preview: true };
  }
  const theme = enabled ? holidayOn(list, today()) : null;
  return theme ? { theme, preview: false } : { theme: null, preview: false };
}

/** Change a holiday, or add one when the id is empty. */
export async function saveHoliday(actor: Actor, raw: Record<string, unknown>) {
  requirePerm(actor, "admin.settings");
  const { list } = await holidaySettings();
  const existing = raw.id ? list.find((h) => h.id === raw.id) : undefined;
  if (raw.id && !existing) throw new UserError("That holiday was removed. Refresh the page.");
  const h = holidaySchema.parse({ ...raw, id: existing?.id ?? `custom-${crypto.randomUUID().slice(0, 8)}`, rule: existing?.rule ?? "date" });
  const d = new Date(Date.UTC(h.year ?? 2024, h.month - 1, h.day)); // 2024: a leap year, so Feb 29 is allowed
  if (d.getUTCMonth() !== h.month - 1) throw new UserError("That date doesn't exist.");
  await saveSettings(actor, { "holiday.list": existing ? list.map((x) => (x.id === h.id ? h : x)) : [...list, h] });
  return h;
}

/** Put a built-in holiday back to its original look and dates; remove one the office added. */
export async function resetHoliday(actor: Actor, id: string) {
  requirePerm(actor, "admin.settings");
  const { list } = await holidaySettings();
  const original = HOLIDAY_DEFAULTS.find((h) => h.id === id);
  await saveSettings(actor, { "holiday.list": original ? list.map((h) => (h.id === id ? original : h)) : list.filter((h) => h.id !== id) });
}
