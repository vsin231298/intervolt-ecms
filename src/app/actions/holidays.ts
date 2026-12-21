"use server";

import { cookies } from "next/headers";
import { run, str, type ActionState } from "@/lib/action";
import { requirePerm } from "@/lib/actor";
import { UserError } from "@/lib/errors";
import { saveSettings } from "@/services/admin";
import { PREVIEW_COOKIE, resetHoliday, saveHoliday } from "@/services/holidays";

export async function saveHolidayAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(str(d.holiday));
    } catch {
      throw new UserError("Something was missing. Refresh the page and try again.");
    }
    const h = await saveHoliday(actor, raw);
    return `${h.name} saved.`;
  });
}

export async function resetHolidayAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => void (await resetHoliday(actor, str(d.id))));
}

export async function holidaySwitchAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => void (await saveSettings(actor, { "holiday.enabled": d.on === "1" })));
}

/** Show a theme to this admin only, for an hour. An empty id stops it. */
export async function previewHolidayAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    requirePerm(actor, "admin.settings");
    const jar = await cookies();
    if (str(d.id)) jar.set(PREVIEW_COOKIE, str(d.id), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 3600 });
    else jar.delete(PREVIEW_COOKIE);
  });
}
