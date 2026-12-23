import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import path from "path";
import { emailReady, resetGraphToken, sendEmail } from "@/lib/messaging";

const KEYS = ["M365_TENANT_ID", "M365_CLIENT_ID", "M365_CLIENT_SECRET", "M365_SENDER", "SMTP_HOST", "SMTP_FROM"];
const saved: Record<string, string | undefined> = {};

describe("email through a Microsoft 365 shared mailbox", () => {
  beforeEach(() => {
    for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
    resetGraphToken();
  });
  afterEach(() => {
    for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    vi.unstubAllGlobals();
  });

  it("is off until set up", async () => {
    expect(emailReady()).toBe(false);
    expect(await sendEmail("a@b.c", "Hi", "x")).toEqual({ sent: false, error: "Email is not set up" });
  });

  it("signs in once and sends as the shared mailbox, with the logo inline", async () => {
    Object.assign(process.env, { M365_TENANT_ID: "tenant", M365_CLIENT_ID: "client", M365_CLIENT_SECRET: "secret", M365_SENDER: "no-reply@intervoltelectric.com" });
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes("login.microsoftonline.com")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      return new Response(null, { status: 202 });
    }));
    const logo = { filename: "logo.png", path: path.join(process.cwd(), "public", "brand", "logo.png"), cid: "intervolt-logo" };
    expect(emailReady()).toBe(true);
    expect(await sendEmail("walter@intervolt.ca", "Welcome", "plain", { html: "<b>hi</b>", attachments: [logo] })).toEqual({ sent: true });
    expect(await sendEmail("jim@intervolt.ca", "Again", "plain")).toEqual({ sent: true });

    expect(calls.filter((c) => c.url.includes("login.microsoftonline.com/tenant/"))).toHaveLength(1);
    const sends = calls.filter((c) => c.url.includes("graph.microsoft.com"));
    expect(sends[0].url).toBe("https://graph.microsoft.com/v1.0/users/no-reply%40intervoltelectric.com/sendMail");
    expect((sends[0].init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    const body = JSON.parse(String(sends[0].init.body));
    expect(body.message.body).toEqual({ contentType: "HTML", content: "<b>hi</b>" });
    expect(body.message.toRecipients).toEqual([{ emailAddress: { address: "walter@intervolt.ca" } }]);
    expect(body.message.attachments[0]).toMatchObject({ name: "logo.png", contentType: "image/png", contentId: "intervolt-logo", isInline: true });
    expect(body.message.attachments[0].contentBytes.length).toBeGreaterThan(100);
    expect(JSON.parse(String(sends[1].init.body)).message.body).toEqual({ contentType: "Text", content: "plain" });
  });

  it("reports a failure instead of throwing", async () => {
    Object.assign(process.env, { M365_TENANT_ID: "tenant", M365_CLIENT_ID: "client", M365_CLIENT_SECRET: "wrong", M365_SENDER: "no-reply@intervoltelectric.com" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "invalid_client" }), { status: 401 })));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendEmail("a@b.c", "Hi", "x")).toEqual({ sent: false, error: "The email could not be sent" });
    err.mockRestore();
  });
});
