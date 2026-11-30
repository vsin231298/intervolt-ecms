"use server";

import { filesFrom, run, str, type ActionState } from "@/lib/action";
import { parseDate, today } from "@/lib/dates";
import { UserError } from "@/lib/errors";
import * as mat from "@/services/materials";

const items = (fd: FormData) => mat.parseItems(fd.getAll("itemName").map(String), fd.getAll("itemQty").map(String), fd.getAll("itemUnit").map(String));

export async function requestMaterialAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d, fd) => {
    const input = mat.requestSchema.parse({ jobName: str(d.jobName), neededBy: str(d.neededBy), notes: str(d.notes), source: str(d.source) || "REQUEST" });
    await mat.requestMaterial(actor, str(d.projectId) || null, items(fd), input, await filesFrom(fd, "photos"));
    return input.source === "PICKUP" ? "Pickup logged. Thanks!" : "Request sent. Office will update the status.";
  });
}

export async function receiveMaterialAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d, fd) => {
    await mat.receiveRequest(actor, str(d.id), await filesFrom(fd, "slips"), str(d.note));
    return "Marked received.";
  });
}

export async function cancelMaterialAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    await mat.cancelRequest(actor, str(d.id));
    return "Request cancelled.";
  });
}

export async function setMaterialStatusAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    const s = str(d.status);
    if (s !== "PROCESSED" && s !== "DELIVERED") throw new UserError("Pick a status.");
    await mat.setRequestStatus(actor, str(d.id), s, str(d.note));
    return s === "PROCESSED" ? "Marked processed." : "Marked delivered.";
  });
}

export async function dailyUsageAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d, fd) => {
    const day = parseDate(str(d.usedOn)) ?? today();
    const n = await mat.logDailyUsage(actor, str(d.projectId), day, items(fd), str(d.note));
    return `Sent ${n} item${n === 1 ? "" : "s"}. Thanks!`;
  });
}

export async function tagMaterialJobAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d) => {
    await mat.tagRequestJob(actor, str(d.id), str(d.projectId) || null);
    return str(d.projectId) ? "Tagged to job." : "Job tag removed.";
  });
}
