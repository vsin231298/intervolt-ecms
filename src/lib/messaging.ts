import fs from "fs/promises";
import path from "path";
import nodemailer from "nodemailer";

/**
 * Outgoing email (invites, password resets, reminders). Two ways to switch it on in .env:
 *
 * 1. Microsoft 365 shared mailbox (recommended, no licence and no password needed):
 *      M365_TENANT_ID, M365_CLIENT_ID, M365_CLIENT_SECRET, M365_SENDER (e.g. no-reply@intervoltelectric.com)
 *    The app sends through Microsoft Graph as that mailbox. See docs/EMAIL.md for the Entra setup.
 *
 * 2. Any SMTP mailbox with a username and password (kept as a fallback):
 *      SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_FROM (e.g. "Intervolt <office@intervoltelectric.com>")
 *
 * If both are filled in, Microsoft 365 is used. When neither is set up, nothing is sent and the
 * caller falls back to "send it yourself" buttons.
 * Text messages are sent by the office from their own phone (tap-to-text), so there is no SMS service.
 */
export type SendResult = { sent: boolean; error?: string };
type Attachment = { filename: string; path: string; cid: string };
type Extra = { html?: string; attachments?: Attachment[] };

export const graphReady = () =>
  !!(process.env.M365_TENANT_ID && process.env.M365_CLIENT_ID && process.env.M365_CLIENT_SECRET && process.env.M365_SENDER);
export const smtpReady = () => !!(process.env.SMTP_HOST && process.env.SMTP_FROM);
export const emailReady = () => graphReady() || smtpReady();

export async function sendEmail(to: string, subject: string, text: string, extra?: Extra): Promise<SendResult> {
  if (!emailReady()) return { sent: false, error: "Email is not set up" };
  try {
    if (graphReady()) await sendViaGraph(to, subject, text, extra);
    else await sendViaSmtp(to, subject, text, extra);
    return { sent: true };
  } catch (e) {
    console.error("[email]", e);
    return { sent: false, error: "The email could not be sent" };
  }
}

async function sendViaSmtp(to: string, subject: string, text: string, extra?: Extra) {
  const port = Number(process.env.SMTP_PORT || 587);
  const t = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  await t.sendMail({ from: process.env.SMTP_FROM, to, subject, text, ...extra });
}

// ---- Microsoft Graph (client credentials) ----

let cachedToken: { value: string; expires: number } | null = null;

/** For tests: forget the cached Graph token. */
export const resetGraphToken = () => { cachedToken = null; };

async function graphToken(): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(process.env.M365_TENANT_ID!)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.M365_CLIENT_ID!,
      client_secret: process.env.M365_CLIENT_SECRET!,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) throw new Error(`Microsoft sign-in failed (${res.status}): ${body.error ?? ""} ${body.error_description ?? ""}`.trim());
  cachedToken = { value: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

const mimeFor = (file: string) => ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".pdf": "application/pdf" } as Record<string, string>)[path.extname(file).toLowerCase()] ?? "application/octet-stream";

async function sendViaGraph(to: string, subject: string, text: string, extra?: Extra) {
  const sender = process.env.M365_SENDER!.trim();
  const attachments = await Promise.all((extra?.attachments ?? []).map(async (a) => ({
    "@odata.type": "#microsoft.graph.fileAttachment",
    name: a.filename,
    contentType: mimeFor(a.path),
    contentBytes: (await fs.readFile(a.path)).toString("base64"),
    contentId: a.cid,
    isInline: true,
  })));
  const message = {
    subject,
    body: extra?.html ? { contentType: "HTML", content: extra.html } : { contentType: "Text", content: text },
    toRecipients: to.split(",").map((s) => s.trim()).filter(Boolean).map((address) => ({ emailAddress: { address } })),
    ...(attachments.length ? { attachments } : {}),
  };
  const send = async () => fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await graphToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message, saveToSentItems: true }),
  });
  let res = await send();
  if (res.status === 401) { resetGraphToken(); res = await send(); }
  if (!res.ok) throw new Error(`Microsoft Graph sendMail failed (${res.status}): ${await res.text().catch(() => "")}`);
}
