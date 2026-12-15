import "server-only";
import fs from "fs/promises";
import path from "path";

/**
 * SharePoint files, read from the folder OneDrive syncs onto the office PC.
 * docker-compose mounts that folder (SHAREPOINT_DIR in .env) read-only at SHAREPOINT_LOCAL_DIR.
 * Paths in the app are always relative to that root ("Projects/WO-2026-0142 Block F").
 */
export const sharePointRoot = () => process.env.SHAREPOINT_LOCAL_DIR || "";

export async function sharePointReady() {
  const root = sharePointRoot();
  if (!root) return false;
  try {
    const entries = await fs.readdir(root);
    return entries.length > 0;
  } catch {
    return false;
  }
}

/** Clean a relative path: forward slashes, no leading slash, no "." or ".." parts. */
export function cleanRel(rel: string | null | undefined) {
  return (rel ?? "").replace(/\\/g, "/").split("/").map((p) => p.trim()).filter((p) => p && p !== "." && p !== "..").join("/");
}

/** Absolute path for a relative one, refusing anything that escapes the root (also through links). */
export async function resolveInside(rel: string) {
  const root = await fs.realpath(sharePointRoot());
  const abs = await fs.realpath(path.join(root, cleanRel(rel)));
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error("Outside the project files folder");
  return abs;
}

export type SpEntry = { name: string; rel: string; folder: boolean; size: number; modified: Date };

const hidden = (n: string) => n.startsWith(".") || n.startsWith("~$") || n === "desktop.ini" || n === "Thumbs.db";

export async function listFolder(rel: string): Promise<SpEntry[]> {
  const base = cleanRel(rel);
  const abs = await resolveInside(base);
  const names = (await fs.readdir(abs)).filter((n) => !hidden(n));
  const out: SpEntry[] = [];
  for (const name of names) {
    try {
      const st = await fs.stat(path.join(abs, name));
      out.push({ name, rel: base ? `${base}/${name}` : name, folder: st.isDirectory(), size: st.size, modified: st.mtime });
    } catch {
      // unreadable entry (e.g. a broken OneDrive placeholder): skip it
    }
  }
  return out.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Folders (up to 3 levels down) whose name contains the job number, e.g. "WO-2026-0142". */
export async function suggestFolders(needle: string, limit = 8) {
  const want = needle.toLowerCase();
  const found: string[] = [];
  async function walk(rel: string, depth: number) {
    if (found.length >= limit || depth > 3) return;
    let entries: SpEntry[] = [];
    try { entries = await listFolder(rel); } catch { return; }
    for (const e of entries.filter((x) => x.folder)) {
      if (e.name.toLowerCase().includes(want)) found.push(e.rel);
      else await walk(e.rel, depth + 1);
      if (found.length >= limit) return;
    }
  }
  if (want) await walk("", 1);
  return found;
}

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".txt": "text/plain", ".csv": "text/csv",
  ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".dwg": "application/acad", ".zip": "application/zip",
};
export const mimeFor = (name: string) => TYPES[path.extname(name).toLowerCase()] ?? "application/octet-stream";
