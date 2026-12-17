import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { materialFileFor } from "@/services/materials";
import { UserError } from "@/lib/errors";
import { storage } from "@/lib/storage";
import { etagMatches, fileResponse, notModified, type FileResponseOptions } from "@/lib/fileResponse";

/** Material request photo or packing slip. Requester, office, or people on the tagged job. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await currentUser();
  if (!actor) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  try {
    const a = await materialFileFor(actor, id);
    const inline = new URL(req.url).searchParams.get("inline") === "1" && /^(image\/(png|jpe?g|gif|webp|bmp)|application\/pdf)/.test(a.mimeType);
    const opts: FileResponseOptions = { fileName: a.fileName, contentType: a.mimeType, inline, etag: `${a.id}-${inline ? "i" : "a"}`, immutable: true };
    if (etagMatches(req, opts.etag)) return notModified(opts);
    const { body, size } = await storage().open(a.storageKey);
    return fileResponse(body, { ...opts, size });
  } catch (e) {
    const status = e instanceof UserError ? 404 : 500;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: e instanceof UserError ? e.message : "Could not read file" }, { status });
  }
}
