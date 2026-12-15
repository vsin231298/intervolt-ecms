"use server";

import path from "path";
import { run, str, filesFrom, type ActionState } from "@/lib/action";
import { requirePerm, type Actor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/errors";
import { cleanRel, sharePointWritable, spDelete, spMakeFolder, spMove, spRename, spSaveFile } from "@/lib/sharepoint";

/** Changes to the P: drive from the app. Office only, only when .env allows it, every change logged. */
async function guard(actor: Actor) {
  requirePerm(actor, "documents.view");
  if (!(await sharePointWritable())) throw new UserError("Changes to project files are turned off. The app can only view them.");
}
const log = (actor: Actor, action: string, rel: string, summary: string) =>
  prisma.auditLog.create({ data: { userId: actor.id, action: `projectfiles.${action}`, entityType: "SharePointFile", entityId: rel.slice(0, 190), summary: summary.slice(0, 500) } });
const nice = (e: unknown): never => {
  if (e instanceof UserError) throw e;
  const err = e as NodeJS.ErrnoException;
  if (err?.code === "EACCES" || err?.code === "EPERM" || err?.code === "EROFS") throw new UserError("The server didn't allow that change. Check the Windows account in .env can edit this folder.");
  if (err?.code === "ENOENT") throw new UserError("That file or folder is gone. Someone may have moved or deleted it on the PC. Refresh the page.");
  if (err?.code === "EBUSY") throw new UserError("That file is open on someone's PC. Close it and try again.");
  throw new UserError(err?.message || "Something went wrong.");
};

export async function pfUploadAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d, fd) => {
    await guard(actor);
    const dir = cleanRel(str(d.dir));
    const files = await filesFrom(fd, "files");
    if (!files.length) throw new UserError("Choose at least one file.");
    const saved: string[] = [];
    for (const f of files) {
      const rel = await spSaveFile(dir, f.name, f.data).catch(nice);
      saved.push(path.posix.basename(rel));
      await log(actor, "upload", rel, `Uploaded ${rel}`);
    }
    return saved.length === 1 ? `Saved ${saved[0]}.` : `Saved ${saved.length} files.`;
  });
}

export async function pfFolderAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    await guard(actor);
    const rel = await spMakeFolder(cleanRel(str(d.dir)), str(d.name)).catch(nice);
    await log(actor, "mkdir", rel, `Made folder ${rel}`);
    return `Folder ${path.posix.basename(rel)} made.`;
  });
}

export async function pfRenameAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    await guard(actor);
    const from = cleanRel(str(d.path));
    const to = await spRename(from, str(d.name)).catch(nice);
    await log(actor, "rename", to, `Renamed ${from} to ${path.posix.basename(to)}`);
    return `Renamed to ${path.posix.basename(to)}.`;
  });
}

export async function pfMoveAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    await guard(actor);
    const from = cleanRel(str(d.path));
    const to = await spMove(from, str(d.dest)).catch(nice);
    await log(actor, "move", to, `Moved ${from} to ${path.posix.dirname(to)}`);
    return `Moved to ${path.posix.dirname(to) === "." ? "Project files" : path.posix.dirname(to)}.`;
  });
}

export async function pfDeleteAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    await guard(actor);
    const rel = cleanRel(str(d.path));
    const kind = await spDelete(rel).catch(nice);
    await log(actor, "delete", rel, `Deleted ${kind} ${rel}`);
    return `Deleted ${path.posix.basename(rel)}.`;
  });
}
