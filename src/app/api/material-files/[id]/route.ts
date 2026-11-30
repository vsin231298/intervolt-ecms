import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { readMaterialFile } from "@/services/materials";
import { UserError } from "@/lib/errors";

/** Material request photo or packing slip. Requester, office, or people on the tagged job. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await currentUser();
  if (!actor) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await params;
  try {
    const { file: a, data } = await readMaterialFile(actor, id);
    const inline = new URL(req.url).searchParams.get("inline") === "1" && /^(image\/(png|jpe?g|gif|webp|bmp)|application\/pdf)/.test(a.mimeType);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": inline ? a.mimeType : a.mimeType || "application/octet-stream",
        "Content-Length": String(data.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.fileName)}`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (e) {
    const status = e instanceof UserError ? 404 : 500;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: e instanceof UserError ? e.message : "Could not read file" }, { status });
  }
}
