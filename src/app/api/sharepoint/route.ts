import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { cleanRel, mimeFor, resolveInside } from "@/lib/sharepoint";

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
    if (st.size > MAX) return NextResponse.json({ error: "File is too large to open here (over 200 MB). Open it from SharePoint." }, { status: 413 });
    const data = await fs.readFile(abs);
    const name = path.basename(abs);
    const type = mimeFor(name);
    const inline = url.searchParams.get("inline") === "1" && /^(image\/|application\/pdf|text\/plain)/.test(type);
    await prisma.auditLog.create({ data: { userId: actor.id, action: "sharepoint.download", entityType: "SharePointFile", entityId: rel.slice(0, 190), summary: `Opened SharePoint file ${rel}` } });
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": type,
        "Content-Length": String(data.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found. If it's a OneDrive online-only file, set the folder to \"Always keep on this device\" on the office PC." }, { status: 404 });
  }
}
