"use server";

import { run, str, type ActionState } from "@/lib/action";
import { zBool } from "@/lib/forms";
import { UserError } from "@/lib/errors";
import { SETTING_DEFAULTS, type SettingKey } from "@/lib/settings";
import * as admin from "@/services/admin";
import { runScheduledJobs } from "@/services/automation";
import { requirePerm } from "@/lib/actor";
import { parseLatLng } from "@/lib/geo";
import { currentPublicLink } from "@/lib/publicLink";
import { headers } from "next/headers";
import { INVITE_DAYS } from "@/lib/inviteLinks";
import { sendEmail } from "@/lib/messaging";
import { getSetting } from "@/lib/settings";
import { brandedEmail, logoAttachment } from "@/lib/emailTemplate";

export async function saveUserAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    await admin.saveUser(actor, str(d.userId) || null, admin.userSchema.parse({ ...d, active: d.userId ? zBool.parse(d.active ?? "") : true }));
    return d.userId ? "User saved." : "User created. Share the temporary password with them securely.";
  });
}

export async function deletePersonAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const r = await admin.deletePerson(actor, { userId: str(d.userId) || null, workerId: str(d.workerId) || null, confirm: str(d.confirm) });
    return { message: r.keptProfile ? `${r.name}: login deleted. Their past hours stay under an inactive employee profile.` : `${r.name} deleted.`, redirectTo: str(d.back) || undefined };
  });
}

/** Email a set-your-own-password link. The message is JSON for InviteForm: the text, phone and whether the email went. */
async function deliver(user: { name: string; email: string }, token: string, phone: string | null, fresh: boolean) {
  const base = (await currentPublicLink()) ?? process.env.APP_URL ?? (await origin());
  const link = `${base.replace(/\/$/, "")}/join/${token}`;
  const [company, address, phoneNo, companyEmail, template, subject] = await Promise.all([
    getSetting("company.name"), getSetting("company.address"), getSetting("company.phone"), getSetting("company.email"),
    getSetting(fresh ? "invite.message" : "invite.resetMessage"), getSetting("invite.subject"),
  ]);
  const text = fillInvite(String(template), { first: user.name.split(" ")[0], name: user.name, email: user.email, link, days: String(INVITE_DAYS), company: String(company) });
  const html = brandedEmail({
    heading: fresh ? `Welcome to ${company}` : "Set your password", text, link, button: fresh ? "Create your password" : "Set a new password",
    company: { name: String(company), address: String(address), phone: String(phoneNo), email: String(companyEmail) },
  });
  const email = await sendEmail(user.email, fresh ? String(subject) : `Set your ${company} app password`, text, { html, attachments: [logoAttachment()] });
  return JSON.stringify({ text, phone, email });
}

export async function inviteWorkerAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const r = await admin.inviteWorker(actor, admin.inviteSchema.parse(d));
    return deliver(r.user, r.token, r.phone, true);
  });
}

/** New user without a password: they get a one-time link to create their own. */
export async function addUserAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const u = await admin.saveUser(actor, null, admin.userSchema.parse({ ...d, password: "", active: true }));
    const r = await admin.passwordLink(actor, u.id);
    return deliver(r.user, r.token, r.phone, true);
  });
}

export async function passwordLinkAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const r = await admin.passwordLink(actor, str(d.userId));
    return deliver(r.user, r.token, r.phone, false);
  });
}

/** Put the person's details into the invite wording; the link is always included. */
function fillInvite(template: string, v: Record<string, string>) {
  const text = template.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? v[k] : m)).trim();
  return text.includes(v.link) ? text : `${text}\n${v.link}`;
}

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  return host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : "";
}

export async function saveSettingsAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const values: Partial<Record<SettingKey, unknown>> = {};
    for (const key of Object.keys(SETTING_DEFAULTS) as SettingKey[]) {
      const field = `s__${key}`;
      const def = SETTING_DEFAULTS[key];
      if (typeof def === "boolean") {
        if (fd.has(`${field}__present`)) values[key] = fd.get(field) === "on";
        continue;
      }
      if (!fd.has(field)) continue;
      const raw = str(d[field]);
      if (typeof def === "number") values[key] = Number(raw);
      else if (typeof def === "string") values[key] = raw;
      else if (Array.isArray(def) && ((def as readonly unknown[]).length === 0 || typeof def[0] !== "object")) {
        const list = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        values[key] = typeof def[0] === "number" ? list.map(Number) : list;
      } else {
        try {
          values[key] = JSON.parse(raw);
        } catch {
          throw new UserError(`${key} is not valid JSON.`);
        }
      }
    }
    await admin.saveSettings(actor, values);
    return "Settings saved.";
  });
}

export async function saveOrgAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const o = await admin.saveOrganization(actor, str(d.orgId) || null, admin.orgSchema.parse({ ...d, active: d.orgId ? zBool.parse(d.active ?? "") : true }));
    return d.orgId ? "Saved." : { redirectTo: `/directory/${o.id}` };
  });
}
export async function addContactAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => void (await admin.addContact(actor, str(d.orgId), admin.contactSchema.parse(d))));
}
export async function deleteContactAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => void (await admin.deleteContact(actor, str(d.id))));
}

export async function saveEventAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    await admin.saveEvent(actor, str(d.eventId) || null, admin.eventSchema.parse({ ...d, attendeeIds: d.attendeeIds ?? [] }));
    return "Meeting saved.";
  });
}
export async function deleteEventAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => void (await admin.deleteEvent(actor, str(d.eventId))));
}

export async function markReadAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => void (await admin.markNotificationsRead(actor, d.all ? "all" : [str(d.id)])));
}

export async function runJobsNowAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor) => {
    requirePerm(actor, "admin.settings");
    const counts = await runScheduledJobs();
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return `Reminders checked: ${total} new notification(s).`;
  });
}

export async function officeLocationAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const text = str(d.pin).trim();
    const pin = text ? parseLatLng(text) : null;
    if (text && !pin) throw new UserError("Enter the office location as latitude, longitude, for example 43.653200, -79.383200.");
    await admin.saveSettings(actor, { "field.officeAddress": str(d.address).trim(), "field.officePin": pin ? `${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}` : "" });
    return pin ? "Office location saved." : "Office location cleared.";
  });
}
