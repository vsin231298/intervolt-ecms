"use server";

import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { errorMessage } from "@/lib/action";
import { parseDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/errors";
import * as labour from "@/services/labour";

/** Dispatch board actions: called straight from drag and drop (no form). */
export type DispatchResult = { ok: boolean; error?: string; warnings?: string[]; id?: string; published?: number };

async function go(fn: (actor: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<Omit<DispatchResult, "ok">>): Promise<DispatchResult> {
  const actor = await currentUser();
  if (!actor) return { ok: false, error: "Your session has expired. Sign in again." };
  try {
    const r = await fn(actor);
    revalidatePath("/dispatch");
    revalidatePath("/schedule");
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}
const day = (iso: string) => { const d = parseDate(iso); if (!d) throw new UserError("Bad date."); return d; };

export async function dispatchAdd(projectId: string, workerId: string, dateIso: string, startTime: string, endTime: string, breakMin: number) {
  return go(async (actor) => {
    const date = day(dateIso);
    const r = await labour.scheduleWorkers(actor, projectId, { workerIds: [workerId], fromDate: date, toDate: date, includeWeekends: true, startTime: startTime || undefined, endTime: endTime || undefined, breakMin, publish: false });
    const a = await prisma.labourAssignment.findUnique({ where: { workerId_projectId_date: { workerId, projectId, date } }, select: { id: true } });
    return { id: a?.id, warnings: r.warnings };
  });
}

export async function dispatchMove(id: string, workerId: string, dateIso: string) {
  return go(async (actor) => labour.moveShift(actor, id, workerId, day(dateIso)));
}

export async function dispatchRemove(id: string) {
  return go(async (actor) => { await labour.removeAssignment(actor, id); return {}; });
}

export async function dispatchPublish(fromIso: string, toIso: string) {
  return go(async (actor) => ({ published: await labour.publishSchedule(actor, day(fromIso), day(toIso)) }));
}
