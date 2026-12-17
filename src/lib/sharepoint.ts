import "server-only";
import fs from "fs/promises";
import path from "path";

/**
 * SharePoint files, read from the folder OneDrive syncs onto the office PC.
 * docker-compose mounts that folder (SHAREPOINT_DIR in .env) read-only at SHAREPOINT_LOCAL_DIR.
 * Paths in the app are always relative to that root ("Projects/WO-2026-0142 Block F").
 */
export const sharePointRoot = () => process.env.SHAREPOINT_LOCAL_DIR || "";

// The share is on another computer, so every look at it is a trip over the network.
// Remember the answers that rarely change for a short while instead of asking on every page.
const REMEMBER_MS = 30_000;
let readyCache: { at: number; ok: boolean } | null = null;
let rootCache: { at: number; root: string; real: string } | null = null;

export async function sharePointReady() {
  const root = sharePointRoot();
  if (!root) return false;
  if (readyCache && readyCache.ok && Date.now() - readyCache.at < REMEMBER_MS) return true;
  let ok = false;
  try {
    // Only needs to see one entry, not list the whole top folder.
    const dir = await fs.opendir(root);
    try { ok = (await dir.read()) !== null; } finally { await dir.close().catch(() => undefined); }
  } catch {
    ok = false;
  }
  readyCache = { at: Date.now(), ok };
  return ok;
}

async function realRoot() {
  const root = sharePointRoot();
  if (rootCache && rootCache.root === root && Date.now() - rootCache.at < REMEMBER_MS) return rootCache.real;
  const real = await fs.realpath(root);
  rootCache = { at: Date.now(), root, real };
  return real;
}

/** Run fn over items, a few at a time, keeping the order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Clean a relative path: forward slashes, no leading slash, no "." or ".." parts. */
export function cleanRel(rel: string | null | undefined) {
  return (rel ?? "").replace(/\\/g, "/").split("/").map((p) => p.trim()).filter((p) => p && p !== "." && p !== "..").join("/");
}

/** Absolute path for a relative one, refusing anything that escapes the root (also through links). */
export async function resolveInside(rel: string) {
  const root = await realRoot();
  const abs = await fs.realpath(path.join(root, cleanRel(rel)));
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error("Outside the project files folder");
  return abs;
}

export type SpEntry = { name: string; rel: string; folder: boolean; size: number; modified: Date };

const hidden = (n: string) => n.startsWith(".") || n.startsWith("~$") || n === "desktop.ini" || n === "Thumbs.db";

export async function listFolder(rel: string): Promise<SpEntry[]> {
  const base = cleanRel(rel);
  const abs = await resolveInside(base);
  const dirents = (await fs.readdir(abs, { withFileTypes: true })).filter((d) => !hidden(d.name));
  // Looking up each file's size and date is one trip to the file server per file:
  // do several at once instead of one after another. Folders show neither, so they need no trip.
  const found = await mapLimit(dirents, 16, async (d): Promise<SpEntry | null> => {
    const rel = base ? `${base}/${d.name}` : d.name;
    if (d.isDirectory()) return { name: d.name, rel, folder: true, size: 0, modified: new Date(0) };
    try {
      const st = await fs.stat(path.join(abs, d.name));
      return { name: d.name, rel, folder: st.isDirectory(), size: st.size, modified: st.mtime };
    } catch {
      return null; // unreadable entry (e.g. a broken OneDrive placeholder): skip it
    }
  });
  const out = found.filter((e): e is SpEntry => e !== null);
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

// ───────────── Changing files (only when the share is mounted read-write) ─────────────

/** True when .env turns on changes (FILESHARE_MODE=rw) and the folder really accepts writes. */
export async function sharePointWritable() {
  const mode = (process.env.SHAREPOINT_WRITABLE || "").toLowerCase();
  if (mode !== "rw" && mode !== "1" && mode !== "true") return false;
  try {
    await fs.access(sharePointRoot(), fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

const BAD_NAME = /[<>:"/\\|?*\u0000-\u001f]/;
/** A single file or folder name that Windows accepts. */
export function cleanName(name: string) {
  const n = (name ?? "").trim().replace(/[. ]+$/, "");
  if (!n || n === "." || n === ".." || BAD_NAME.test(n) || n.length > 200) throw new Error(`"${name}" can't be used as a name. Avoid < > : " / \\ | ? *`);
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) throw new Error(`"${name}" is a reserved name in Windows.`);
  return n;
}

async function exists(p: string) {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

/** Save an uploaded file into a folder. Never overwrites: adds " (2)", " (3)"… if the name is taken. */
export async function spSaveFile(dirRel: string, name: string, data: Buffer) {
  const dir = await resolveInside(dirRel);
  const clean = cleanName(path.basename(name.replace(/\\/g, "/")));
  const ext = path.extname(clean);
  const stem = clean.slice(0, clean.length - ext.length);
  let finalName = clean;
  for (let i = 2; await exists(path.join(dir, finalName)); i++) finalName = `${stem} (${i})${ext}`;
  await fs.writeFile(path.join(dir, finalName), data, { flag: "wx" });
  return cleanRel(`${cleanRel(dirRel)}/${finalName}`);
}

export async function spMakeFolder(dirRel: string, name: string) {
  const dir = await resolveInside(dirRel);
  const n = cleanName(name);
  if (await exists(path.join(dir, n))) throw new Error(`"${n}" already exists here.`);
  await fs.mkdir(path.join(dir, n));
  return cleanRel(`${cleanRel(dirRel)}/${n}`);
}

export async function spRename(rel: string, newName: string) {
  const abs = await resolveInside(rel);
  if (abs === (await fs.realpath(sharePointRoot()))) throw new Error("The top folder can't be renamed.");
  const n = cleanName(newName);
  const target = path.join(path.dirname(abs), n);
  if (target === abs) return cleanRel(rel);
  if ((await exists(target)) && target.toLowerCase() !== abs.toLowerCase()) throw new Error(`"${n}" already exists in that folder.`);
  await fs.rename(abs, target);
  return cleanRel(`${path.posix.dirname(cleanRel(rel)).replace(/^\.$/, "")}/${n}`);
}

export async function spMove(rel: string, destDirRel: string) {
  const abs = await resolveInside(rel);
  const root = await fs.realpath(sharePointRoot());
  if (abs === root) throw new Error("The top folder can't be moved.");
  let dest: string;
  try {
    dest = await resolveInside(destDirRel);
  } catch {
    throw new Error(`Folder "${cleanRel(destDirRel) || "Project files"}" wasn't found.`);
  }
  if (!(await fs.stat(dest)).isDirectory()) throw new Error("Pick a folder to move it into.");
  if (dest === abs || dest.startsWith(abs + path.sep)) throw new Error("A folder can't be moved into itself.");
  const target = path.join(dest, path.basename(abs));
  if (target === abs) return cleanRel(rel);
  if (await exists(target)) throw new Error(`"${path.basename(abs)}" already exists in that folder.`);
  await fs.rename(abs, target);
  return cleanRel(`${cleanRel(destDirRel)}/${path.basename(abs)}`);
}

/** Delete a file, or a folder only once it's empty (so a whole job folder can't go in one click). */
export async function spDelete(rel: string) {
  const abs = await resolveInside(rel);
  if (abs === (await fs.realpath(sharePointRoot()))) throw new Error("The top folder can't be deleted.");
  const st = await fs.lstat(abs);
  if (st.isDirectory()) {
    const left = (await fs.readdir(abs)).filter((n) => !hidden(n));
    if (left.length) throw new Error(`"${path.basename(abs)}" still has ${left.length} item(s) in it. Delete or move those first.`);
    await fs.rm(abs, { recursive: true });
    return "folder" as const;
  }
  await fs.unlink(abs);
  return "file" as const;
}
