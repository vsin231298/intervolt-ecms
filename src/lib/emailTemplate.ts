import path from "path";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const paras = (s: string) => s.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:22px;color:#1f2937">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");

export type Company = { name: string; address?: string; phone?: string; email?: string };

/** The company logo, attached inline so it shows without the mail app loading remote images. */
export const logoAttachment = () => ({ filename: "logo.png", path: path.join(process.cwd(), "public", "brand", "logo.png"), cid: "intervolt-logo" });

/**
 * Branded HTML email: logo header, the message, a big button for the link and a company footer.
 * Table layout with inline styles so it looks the same in Outlook, Gmail and phone mail apps.
 */
export function brandedEmail({ heading, text, link, button, company, why }: { heading: string; text: string; link: string; button: string; company: Company; why?: string }) {
  const at = text.indexOf(link);
  const before = at >= 0 ? text.slice(0, at).replace(/[:\s]+$/, ".").replace(/\.\.$/, ".") : text;
  const after = at >= 0 ? text.slice(at + link.length) : "";
  const footer = [company.address, [company.phone, company.email].filter(Boolean).join(" · ")].filter(Boolean).map((l) => esc(l!)).join("<br>");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#eef2f8;font-family:Segoe UI,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f8;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #d6e0ef">
<tr><td align="center" style="padding:28px 24px 20px;border-bottom:4px solid #ec6128"><img src="cid:intervolt-logo" width="190" alt="${esc(company.name)}" style="display:block;width:190px;height:auto;border:0"></td></tr>
<tr><td style="padding:32px 32px 8px">
<h1 style="margin:0 0 20px;font-size:22px;line-height:28px;color:#0d2142;font-weight:600">${esc(heading)}</h1>
${paras(before)}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="border-radius:8px;background:#1e3962"><a href="${esc(link)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">${esc(button)}</a></td></tr></table>
${paras(after)}
<p style="margin:8px 0 24px;font-size:12px;line-height:18px;color:#6b7280">If the button doesn't work, copy this link into your browser:<br><a href="${esc(link)}" style="color:#2b5596;word-break:break-all">${esc(link)}</a></p>
</td></tr>
<tr><td style="padding:20px 32px;background:#0d2142;color:#aec1df;font-size:12px;line-height:18px">
<strong style="color:#ffffff">${esc(company.name)}</strong>${footer ? `<br>${footer}` : ""}
<br><span style="color:#7f93b5">${esc(why ?? `You received this because ${company.name} set up an account for you. If you weren't expecting it, you can ignore this email.`)}</span>
</td></tr></table></td></tr></table></body></html>`;
}
