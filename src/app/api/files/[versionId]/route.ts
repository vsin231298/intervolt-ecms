import { NextResponse, after } from "next/server";
import { currentUser } from "@/lib/auth";
import { versionForDownload } from "@/services/documents";
import { UserError } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { storage } from "@/lib/storage";
import { etagMatches, fileResponse, notModified, type FileResponseOptions } from "@/lib/fileResponse";

export async function GET(req: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const actor = await currentUser();
  if (!actor) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { versionId } = await params;
  try {
    const version = await versionForDownload(actor, versionId);
    const inline = new URL(req.url).searchParams.get("inline") === "1" && /^(image\/|application\/pdf)/.test(version.mimeType);
    // A revision's file never changes, so its checksum identifies it.
    const opts: FileResponseOptions = { fileName: version.fileName, contentType: version.mimeType, inline, etag: `${version.sha256 || version.id}-${inline ? "i" : "a"}`, immutable: true };
    // The audit entry is written after the file is on its way, so opening a file never waits on it.
    after(() => prisma.auditLog.create({ data: { userId: actor.id, action: "document.download", entityType: "Document", entityId: version.documentId, projectId: version.document.projectId, summary: `Downloaded ${version.fileName} (rev ${version.revision})` } }).catch((e) => console.error(e)));
    if (etagMatches(req, opts.etag)) return notModified(opts);
    const { body, size } = await storage().open(version.storageKey);
    return fileResponse(body, { ...opts, size: size || version.sizeBytes });
  } catch (e) {
    const status = e instanceof UserError ? (e.name === "ForbiddenError" ? 403 : 404) : 500;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: e instanceof UserError ? e.message : "Could not read file" }, { status });
  }
}
