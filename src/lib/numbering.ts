import type { Tx } from "./db";
import { getSetting } from "./settings";
import { UserError } from "./errors";

/** Atomically increment a named counter and return the new value. */
export async function nextCounter(tx: Tx, key: string): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("key", "value") VALUES (${key}, 1)
    ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1
    RETURNING "value"`;
  return rows[0].value;
}

const pad = (n: number, w: number) => String(n).padStart(w, "0");

/** Work Order Number, shared by all job types, assigned at creation and kept for life. */
export async function nextWorkOrderNumber(tx: Tx, year = new Date().getFullYear()) {
  const prefix = await getSetting("numbering.workOrderPrefix", tx);
  const continuous = String(await getSetting("numbering.workOrderStyle", tx)).trim().toLowerCase() === "continuous";
  // Skip any number already used (e.g. typed in by hand when tagging an old work order).
  for (;;) {
    const number = continuous ? `${prefix}-${pad(await nextCounter(tx, "wo:all"), 6)}` : `${prefix}-${year}-${pad(await nextCounter(tx, `wo:${year}`), 4)}`;
    if (!(await tx.project.findUnique({ where: { number }, select: { id: true } }))) return number;
  }
}

/** "828", "WO-828", "VOLT-WO-0828" → "VOLT-WO-000828" (continuous style). Anything else is kept as typed. */
export async function canonicalWorkOrderNumber(tx: Tx, raw: string) {
  const s = raw.trim().toUpperCase().replace(/\s+/g, "");
  const prefix = String(await getSetting("numbering.workOrderPrefix", tx));
  const continuous = String(await getSetting("numbering.workOrderStyle", tx)).trim().toLowerCase() === "continuous";
  const m = s.match(/^(?:[A-Z]+-?)*?(?:WO-?)?0*(\d{1,7})$/);
  if (continuous && m && Number(m[1]) > 0) return `${prefix}-${pad(Number(m[1]), 6)}`;
  return s;
}

/** Per-project sequence, e.g. WO-2026-0001-RFI-003 */
export async function nextProjectNumber(tx: Tx, projectId: string, projectNumber: string, kind: "PO" | "RFI" | "ESI" | "CO" | "RFQ" | "MR" | "SD") {
  const n = await nextCounter(tx, `${kind}:${projectId}`);
  return `${projectNumber}-${kind}-${pad(n, kind === "PO" || kind === "RFQ" || kind === "MR" ? 2 : 3)}`;
}

export async function nextInvoiceNumber(tx: Tx, year = new Date().getFullYear()) {
  const n = await nextCounter(tx, `inv:${year}`);
  return `INV-${year}-${pad(n, 4)}`;
}

const isContinuous = async (tx: Tx) => String(await getSetting("numbering.workOrderStyle", tx)).trim().toLowerCase() === "continuous";

/** The number the next new job would get, without using it up. */
export async function peekWorkOrderNumber(tx: Tx, year = new Date().getFullYear()) {
  const prefix = await getSetting("numbering.workOrderPrefix", tx);
  const continuous = await isContinuous(tx);
  const key = continuous ? "wo:all" : `wo:${year}`;
  const row = await tx.counter.findUnique({ where: { key } });
  for (let n = (row?.value ?? 0) + 1; ; n++) {
    const number = continuous ? `${prefix}-${pad(n, 6)}` : `${prefix}-${year}-${pad(n, 4)}`;
    if (!(await tx.project.findUnique({ where: { number }, select: { id: true } }))) return number;
  }
}

/**
 * Number for a new job. An admin may type their own; it must be unused. If it is ahead of the
 * running number, the running number jumps to it so the next suggestion follows on.
 * Everyone else (and a blank box) gets the next number.
 */
export async function chooseWorkOrderNumber(tx: Tx, actor: { role: string }, requested?: string | null) {
  const raw = (requested ?? "").trim();
  if (!raw || actor.role !== "ADMIN") return nextWorkOrderNumber(tx);
  const number = await canonicalWorkOrderNumber(tx, raw);
  if (number.length > 40 || !/^[A-Z0-9][A-Z0-9-]*$/.test(number)) throw new UserError(`"${raw}" isn't a valid work order number.`);
  const taken = await tx.project.findUnique({ where: { number }, select: { id: true } });
  if (taken) throw new UserError(`${number} is already used by another job.`);
  await bumpCounterTo(tx, number);
  return number;
}

/** After a number is typed in by hand, keep the running number at or past it. */
export async function bumpCounterTo(tx: Tx, number: string) {
  if (!(await isContinuous(tx))) return;
  const prefix = String(await getSetting("numbering.workOrderPrefix", tx));
  const m = number.match(new RegExp(`^${prefix.replace(/[^A-Z0-9]/gi, (c) => `\\${c}`)}-(\\d+)$`));
  if (!m) return;
  const n = Number(m[1]);
  await tx.$executeRaw`INSERT INTO "Counter" ("key", "value") VALUES ('wo:all', ${n}) ON CONFLICT ("key") DO UPDATE SET "value" = GREATEST("Counter"."value", ${n})`;
}
