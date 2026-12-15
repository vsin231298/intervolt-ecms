"use server";

import { run, str, filesFrom, type ActionState } from "@/lib/action";
import { parseDate } from "@/lib/dates";
import { UserError } from "@/lib/errors";
import { linkSharePointFolder, setCrewShare, setVersionApproval, uploadDocument } from "@/services/documents";
import { cleanRel, mimeFor, resolveInside } from "@/lib/sharepoint";
import fs from "fs/promises";
import path from "path";
import { redirect } from "next/navigation";

export async function uploadAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d, fd) => {
    const files = await filesFrom(fd, "files");
    if (!files.length) throw new UserError("Choose at least one file.");
    if (str(d.documentId) && files.length > 1) throw new UserError("Upload one file as the new revision.");
    for (const f of files) {
      await uploadDocument(actor, {
        projectId: str(d.projectId) || null,
        folderId: str(d.folderId) || null,
        module: str(d.module) || (str(d.projectId) ? "GENERAL" : "COMPANY"),
        category: str(d.category) || "General",
        title: files.length === 1 ? str(d.title) || undefined : undefined,
        documentId: str(d.documentId) || undefined,
        revisionLabel: str(d.revisionLabel) || undefined,
        note: str(d.note) || undefined,
        workerId: str(d.workerId) || null,
        expiresAt: parseDate(str(d.expiresAt)),
        sharedWithCrew: d.sharedWithCrew === "on",
      }, f);
    }
    return `${files.length} file(s) uploaded.`;
  });
}

export async function approvalAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => void (await setVersionApproval(actor, str(d.versionId), str(d.status) as "APPROVED")));
}

export async function crewShareAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const on = str(d.shared) === "1";
    await setCrewShare(actor, str(d.documentId), on);
    return on ? "Shared with the crew." : "Hidden from the crew.";
  });
}

export async function linkSharePointAction(_p: ActionState, fd: FormData) {
  const projectId = String(fd.get("projectId") ?? "");
  const res = await run(fd, async (actor, d) => {
    await linkSharePointFolder(actor, str(d.projectId), cleanRel(str(d.path)) || null);
    return "SharePoint folder linked.";
  });
  if (res.ok) redirect(`/jobs/${projectId}/documents?tab=sharepoint`);
  return res;
}

/** Copy a SharePoint file into the job's app documents and share it with the crew. */
export async function shareSharePointFileAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const rel = cleanRel(str(d.path));
    let data: Buffer;
    try { data = await fs.readFile(await resolveInside(rel)); } catch { throw new UserError("Couldn't read that file. Make sure it's kept on the office PC (OneDrive: Always keep on this device)."); }
    const name = path.basename(rel);
    await uploadDocument(actor, { projectId: str(d.projectId), module: "GENERAL", category: "Drawings", title: name.replace(/\.[^.]+$/, ""), note: `From SharePoint: ${rel}`, sharedWithCrew: true }, { name, type: mimeFor(name), data });
    return `${name} is now on the crew's phones for this job.`;
  });
}
