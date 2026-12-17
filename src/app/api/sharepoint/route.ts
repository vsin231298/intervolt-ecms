import fs from "fs/promises";
import { createReadStream } from "fs";
import path from "path";
import { Readable } from "stream";
import { NextResponse, after } from "next/server";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { cleanRel, mimeFor, resolveInside } from "@/lib/sharepoint";
import { etagMatches, fileResponse, notModified, type FileResponseOptions } from "@/lib/fileResponse";

const MAX = 200 * 1024 * 1024;

/** Open or download one SharePoint file. Office roles only: the crew never sees SharePoint directly. */
export async function GET(req: Request) {
  const actor = await currentUser();
  if (!actor) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!can(actor.role, "documents.view")) return NextResponse.json({ error: "Not permitted" }, { status: 403 });
  const url = new URL(req.url);
  const rel = cleanRel(url.searchParams.get("path"));
  try {
    const abs = await resolveInside(rel);
    const st = await fs.stat(abs);
    if (!st.isFile()) return NextResponse.json({ error: "Not a file" }, { status: 400 });
    if (st.size > MAX) return NextResponse.json({ error: "File is too large to open here (over 200 MB). Open it from the P: drive." }, { status: 413 });
    const name = path.basename(abs);
    const type = mimeFor(name);
    const inline = url.searchParams.get("inline") === "1" && /^(image\/|application\/pdf|text\/plain)/.test(type);
    // Files on the P: drive can be edited in place, so the tag follows their size and last change.
    const opts: FileResponseOptions = { fileName: name, contentType: type, inline, etag: `${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}-${inline ? "i" : "a"}`, immutable: false };
    after(() => prisma.auditLog.create({ data: { userId: actor.id, action: "sharepoint.download", entityType: "SharePointFile", entityId: rel.slice(0, 190), summary: `Opened project file ${rel}` } }).catch((e) => console.error(e)));
    if (etagMatches(req, opts.etag)) return notModified(opts);
    const body = Readable.toWeb(createReadStream(abs)) as ReadableStream<Uint8Array>;
    return fileResponse(body, { ...opts, size: st.size });
  } catch {
    return NextResponse.json({ error: "File not found. It may have been moved or renamed on the server." }, { status: 404 });
  }
}
