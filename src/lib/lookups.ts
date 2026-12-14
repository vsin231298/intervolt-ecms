import type { OrgType, Role } from "@prisma/client";
import { withManagers } from "@/lib/rbac";
import { prisma } from "./db";

export async function orgOptions(types: OrgType[]) {
  const orgs = await prisma.organization.findMany({ where: { type: { in: types }, active: true }, orderBy: { name: "asc" } });
  return orgs.map((o) => ({ value: o.id, label: o.name }));
}
export async function userOptions(roles?: Role[]) {
  const users = await prisma.user.findMany({ where: { active: true, ...(roles ? { role: { in: withManagers(roles) } } : {}) }, orderBy: { name: "asc" } });
  return users.map((u) => ({ value: u.id, label: u.name }));
}
export async function workerOptions() {
  const ws = await prisma.worker.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  return ws.map((w) => ({ value: w.id, label: `${w.name} — ${w.trade}` }));
}

/** Jobs whose address, name, number or client matches the text (any case). */
export function locationWhere(q: string) {
  const c = { contains: q, mode: "insensitive" as const };
  return { OR: [{ location: c }, { name: c }, { number: c }, { client: { name: c } }] };
}

/** Time entries matching the text in the employee, job, address, client or notes (any case). */
export function timeSearchWhere(q: string) {
  const c = { contains: q, mode: "insensitive" as const };
  return { OR: [{ project: locationWhere(q) }, { worker: { name: c } }, { description: c }, { costCode: c }] };
}
