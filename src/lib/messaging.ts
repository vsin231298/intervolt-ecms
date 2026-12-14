import "server-only";
import nodemailer from "nodemailer";

/**
 * Outgoing email, switched on in .env with your company mailbox:
 *   SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS, SMTP_FROM (e.g. "Intervolt <office@intervoltelectric.com>")
 * When it is not set up, nothing is sent and the caller falls back to "send it yourself" buttons.
 * Text messages are sent by the office from their own phone (tap-to-text), so there is no SMS service.
 */
export type SendResult = { sent: boolean; error?: string };

export const emailReady = () => !!(process.env.SMTP_HOST && process.env.SMTP_FROM);

export async function sendEmail(to: string, subject: string, text: string, extra?: { html?: string; attachments?: { filename: string; path: string; cid: string }[] }): Promise<SendResult> {
  if (!emailReady()) return { sent: false, error: "Email is not set up" };
  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port, secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    await t.sendMail({ from: process.env.SMTP_FROM, to, subject, text, ...extra });
    return { sent: true };
  } catch (e) {
    console.error("[email]", e);
    return { sent: false, error: "The email could not be sent" };
  }
}
