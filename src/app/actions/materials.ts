"use server";

import { filesFrom, run, str, type ActionState } from "@/lib/action";
import { parseDate, today } from "@/lib/dates";
import { UserError } from "@/lib/errors";
import * as mat from "@/services/materials";

const items = (fd: FormData) => mat.parseItems(fd.getAll("itemName").map(String), fd.getAll("itemQty").map(String), fd.getAll("itemUnit").map(String));

export async function requestMaterialAction(_p: ActionState, fd: FormData) {
  return run(fd, async (actor, d, fd) => {
    await mat.requestMaterial(actor, str(d.projectId), items(fd), mat.requestSchema.parse({ neededBy: str(d.neededBy), notes: str(d.notes) }), await filesFrom(fd, "photos"));
    return "Request sent. Office will update the status.";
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
