import "server-only";

/**
 * One way to send a file to the browser, used by every "open / download" link.
 *
 * Speed matters most on phones, where every request goes out through the Cloudflare tunnel:
 *  - The file is streamed, so the phone starts receiving it right away instead of waiting
 *    for the server to load the whole file first.
 *  - Each response carries an ETag. When the same file is opened again the browser asks
 *    "still this one?" and gets a tiny "not changed" answer instead of the whole file.
 *  - Files saved in the app never change (a new revision is a new file), so the phone may
 *    keep them for a while and reopen them without asking the server at all.
 */
export type FileBody = ReadableStream<Uint8Array> | Uint8Array;

export type FileResponseOptions = {
  fileName: string;
  contentType: string;
  inline: boolean;
  size?: number;
  /** Changes whenever the file's contents change. */
  etag: string;
  /** true for files that never change under the same link (documents in the app, chat files). */
  immutable: boolean;
};

const IMMUTABLE_MAX_AGE = 3600; // an hour: long enough for reopening, short enough that losing access takes effect

export function etagMatches(req: Request, etag: string) {
  const inm = req.headers.get("if-none-match");
  if (!inm) return false;
  const tag = quote(etag);
  return inm.split(",").some((t) => {
    const v = t.trim().replace(/^W\//, "");
    return v === tag || v === "*";
  });
}

const quote = (etag: string) => `"${etag.replace(/"/g, "")}"`;

function headers(o: FileResponseOptions) {
  const h: Record<string, string> = {
    "Content-Type": o.contentType || "application/octet-stream",
    "Content-Disposition": `${o.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(o.fileName)}`,
    // private: only the signed-in person's own browser keeps a copy, never Cloudflare or a shared proxy.
    "Cache-Control": o.immutable ? `private, max-age=${IMMUTABLE_MAX_AGE}` : "private, no-cache",
    ETag: quote(o.etag),
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  };
  if (o.size !== undefined && o.size > 0) h["Content-Length"] = String(o.size);
  return h;
}

/** 304 "not changed" for a file the browser already has. */
export function notModified(o: FileResponseOptions) {
  const h = headers(o);
  delete h["Content-Length"];
  return new Response(null, { status: 304, headers: h });
}

export function fileResponse(body: FileBody, o: FileResponseOptions) {
  return new Response(body as BodyInit, { headers: headers(o) });
}
