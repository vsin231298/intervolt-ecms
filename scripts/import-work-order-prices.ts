/**
 * Load the office's priced work order sheet onto the work orders already in the app.
 *
 *   npm run import:work-order-prices              preview only, changes nothing
 *   npm run import:work-order-prices -- --apply   update the jobs
 *   npm run import:work-order-prices -- --undo    put every job back the way it was
 *
 * Each row is matched to a job by its work order number (VOLT-WO-00012 → VOLT-WO-000012), and only
 * if the job looks like the same work (same client / address words, or a visit date inside the job's dates).
 * Rows without a number are matched to a NO-WO job only when exactly one has the same date and name.
 * For each matched job it sets: billing status (Priced / Unpriced / No Charge), amount, a pricing note
 * for anything that isn't a plain amount ("Included in 12", "Ongoing bill"), and the description of work
 * into Scope when Scope is still empty. Rows it can't place are listed and left alone.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient, Prisma } from "@prisma/client";
import { amountsIn, isPlainAmount, priceStatusOf, type PriceStatus } from "../src/lib/pricing";
import { woNumber } from "./import-work-orders";

const prisma = new PrismaClient();
const SETTING = "import.workOrderPrices";
const PREFIX = "VOLT-WO";

export type PRow = { client: string; address: string; work: string; date: string | null; crew: string; wo: string; pricing: string; status: string };
type Before = { id: string; number: string; priceStatus: string | null; priceAmount: string | null; priceNote: string | null; scope: string | null };
type Done = { appliedAt: string; changed: Before[] };
type Job = { id: string; number: string; name: string; location: string | null; siteContactName: string | null; client: string | null; startDate: Date | null; finishDate: Date | null; scope: string | null; priceStatus: string | null };

const pad = (n: number, w: number) => String(n).padStart(w, "0");
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const money = (n: number) => `$${n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STOP = new Set(["the", "and", "inc", "ltd", "limited", "corp", "unit", "street", "ave", "avenue", "road", "blvd", "drive", "crt", "court", "toronto", "ontario", "canada", "service", "services", "call", "contracting", "contractor", "suite", "floor", "office", "head"]);
export const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length >= 3 && !STOP.has(w)));
function lev(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();

/** Same work? Shares a name / address word, or a visit falls inside the job's dates (± 3 days). */
export function looksLikeSameJob(rows: PRow[], job: Pick<Job, "name" | "location" | "siteContactName" | "client" | "startDate" | "finishDate">) {
  const mine = words([job.name, job.location, job.siteContactName, job.client].filter(Boolean).join(" "));
  const near = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && Math.abs(a.length - b.length) <= 1 && lev(a, b) <= 1);
  if (rows.some((r) => [...words(`${r.client} ${r.address}`)].some((w) => [...mine].some((m) => near(w, m))))) return true;
  const from = job.startDate?.getTime(), to = (job.finishDate ?? job.startDate)?.getTime();
  if (from == null || to == null) return false;
  return rows.some((r) => r.date && day(r.date) >= from - 3 * 86_400_000 && day(r.date) <= to + 3 * 86_400_000);
}

/** Status, amount, note and description for one work order (one or more rows of the sheet). */
export function priceFor(rows: PRow[]) {
  const multi = rows.length > 1;
  const noted = new Map<string, string[]>();
  const note = (r: PRow, text: string) => noted.set(text, [...(noted.get(text) ?? []), r.date ?? "no date"]);
  const statuses = rows.map((r) => priceStatusOf(r.status)).filter((s): s is PriceStatus => !!s);
  const amounts: number[] = [];
  const notes: string[] = [];
  for (const r of rows) {
    const p = r.pricing.trim();
    if (!p || p === "-" || p.toUpperCase() === "NA") continue;
    if (isPlainAmount(p)) { amounts.push(amountsIn(p)[0]); continue; }
    if (priceStatusOf(p) && priceStatusOf(p) !== "Billed") { if (multi && priceStatusOf(p) !== priceStatusOf(r.status)) note(r, p); continue; }
    note(r, p);
    const found = amountsIn(p);
    // One price in the text ("Billed - $1,880.00", "Priced job- $12,250.00"), but not a material-only figure.
    if (found.length === 1 && !/material/i.test(p)) amounts.push(found[0]);
  }
  for (const [text, dates] of noted) notes.push(multi ? `${[...new Set(dates)].join(", ")}: ${text}` : text);
  // The same amount on several visits of one work order is one price written twice.
  const seen = new Map<number, number>();
  for (const a of amounts) seen.set(a, (seen.get(a) ?? 0) + 1);
  for (const [a, n] of seen) if (n > 1 && multi) notes.push(`Same amount (${money(a)}) on ${n} visits, counted once`);
  const amount = seen.size ? Math.round([...seen.keys()].reduce((x, y) => x + y, 0) * 100) / 100 : null;

  let status: PriceStatus | null =
    statuses.includes("Unpriced") ? "Unpriced" : statuses.includes("Priced") ? "Priced" : statuses.includes("No Charge") ? "No Charge" : statuses[0] ?? null;
  if (!status) {
    const all = rows.map((r) => r.pricing.toLowerCase()).join(" ");
    status = amount != null ? "Priced" : /no charge|\bn\/c\b/.test(all) ? "No Charge" : /^billed|\bbilled\b/.test(all) ? "Billed" : null;
  }
  const texts = rows.filter((r) => r.work.trim());
  const description = texts.length === 0 ? null
    : texts.length === 1 && !multi ? texts[0].work.trim()
    : texts.map((r) => `${[r.date, r.crew.replace(/\s+/g, " ")].filter(Boolean).join(" · ")}\n${r.work.trim()}`).join("\n\n");
  return { status, amount, note: notes.length ? clip(notes.join("; "), 2000) : null, description };
}

function load(): PRow[] {
  return JSON.parse(readFileSync(join(__dirname, "data", "work-order-prices.json"), "utf8")).rows;
}

async function main() {
  const mode = process.argv.includes("--apply") ? "apply" : process.argv.includes("--undo") ? "undo" : "preview";
  const done = await prisma.setting.findUnique({ where: { key: SETTING } });

  if (mode === "undo") {
    if (!done) return console.log("Nothing to undo: the priced sheet hasn't been loaded.");
    const rec = done.value as unknown as Done;
    await prisma.$transaction(async (t) => {
      for (const b of rec.changed) {
        await t.project.updateMany({ where: { id: b.id }, data: { priceStatus: b.priceStatus, priceAmount: b.priceAmount == null ? null : new Prisma.Decimal(b.priceAmount), priceNote: b.priceNote, scope: b.scope } });
      }
      await t.setting.delete({ where: { key: SETTING } });
    }, { timeout: 300_000 });
    return console.log(`Put ${rec.changed.length} jobs back the way they were before the priced sheet.`);
  }

  const rows = load();
  const groups = new Map<number, PRow[]>();
  const loose: PRow[] = [];
  for (const r of rows) {
    const n = woNumber(r.wo);
    if (n) groups.set(n, [...(groups.get(n) ?? []), r]);
    else if (r.client || r.address || r.work) loose.push(r);
  }
  const numbers = [...groups.keys()].map((n) => `${PREFIX}-${pad(n, 6)}`);
  const select = { id: true, number: true, name: true, location: true, siteContactName: true, startDate: true, finishDate: true, scope: true, priceStatus: true, client: { select: { name: true } } } as const;
  const flat = (p: Prisma.ProjectGetPayload<{ select: typeof select }>): Job => ({ ...p, client: p.client?.name ?? null });
  const jobs = new Map((await prisma.project.findMany({ where: { number: { in: numbers } }, select })).map((p) => [p.number, flat(p)]));
  const noWo = (await prisma.project.findMany({ where: { number: { startsWith: "NO-WO-" } }, select })).map(flat);

  type Plan = { job: Job; rows: PRow[]; price: ReturnType<typeof priceFor> };
  const plans: Plan[] = [];
  const notInApp: [string, PRow[]][] = [];
  const otherJob: [Job, PRow[]][] = [];
  const nothing: string[] = [];
  for (const [n, rs] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    const number = `${PREFIX}-${pad(n, 6)}`;
    const job = jobs.get(number);
    if (!job) { notInApp.push([number, rs]); continue; }
    if (!looksLikeSameJob(rs, job)) { otherJob.push([job, rs]); continue; }
    const price = priceFor(rs);
    if (!price.status && price.amount == null && !price.note && !price.description) { nothing.push(number); continue; }
    plans.push({ job, rows: rs, price });
  }
  const unplaced: PRow[] = [];
  const usedNoWo = new Set<string>();
  for (const r of loose) {
    const k = words(`${r.client} ${r.address}`);
    const hits = r.date ? noWo.filter((j) => !usedNoWo.has(j.id) && j.startDate && j.startDate.toISOString().slice(0, 10) === r.date && [...words(`${j.name} ${j.location ?? ""}`)].some((w) => k.has(w))) : [];
    if (hits.length !== 1) { unplaced.push(r); continue; }
    usedNoWo.add(hits[0].id);
    plans.push({ job: hits[0], rows: [r], price: priceFor([r]) });
  }

  const count = (s: string | null) => plans.filter((p) => p.price.status === s).length;
  const total = plans.reduce((a, p) => a + (p.price.amount ?? 0), 0);
  console.log(`Priced sheet: ${rows.length} rows, ${groups.size} work order numbers, ${loose.length} rows without a number.`);
  console.log(`  ${plans.length} jobs in the app will be updated: ${count("Priced")} Priced, ${count("Unpriced")} Unpriced, ${count("No Charge")} No Charge, ${count("Billed")} Billed, ${count(null)} with no status.`);
  console.log(`  ${plans.filter((p) => p.price.amount != null).length} get an amount, ${money(total)} in all. ${plans.filter((p) => p.price.description && !p.job.scope?.trim()).length} get a description in Scope (jobs that already have a Scope keep theirs).`);
  console.log(`  Left alone: ${notInApp.length} numbers not in the app, ${otherJob.length} numbers that point to a different job in the app, ${unplaced.length} rows without a number that match no single NO-WO job, ${nothing.length} with nothing to add.`);
  const show = (label: string, list: string[]) => { if (list.length) console.log(`\n${label} (${list.length}):\n${list.map((l) => `  ${l}`).join("\n")}`); };
  show("Numbers on the priced sheet that aren't in the app", notInApp.map(([n, rs]) => `${n}  ${clip([rs[0].client, rs[0].address].filter(Boolean).join(" - ") || "(no name)", 50).padEnd(50)}  ${clip(rs.map((r) => r.pricing).filter(Boolean).join(", ") || rs[0].status, 30)}`));
  show("Numbers that point to a different job in the app (check these by hand)", otherJob.map(([j, rs]) => `${j.number}  sheet: ${clip([rs[0].client, rs[0].address].filter(Boolean).join(" - "), 40)}  ·  app: ${clip(j.name, 40)}`));
  show("Rows without a number that couldn't be placed", unplaced.map((r) => `${r.date ?? "no date  "}  ${clip([r.client, r.address].filter(Boolean).join(" - ") || "(no name)", 45).padEnd(45)}  ${clip(r.wo || "(blank)", 20).padEnd(20)}  ${clip(r.pricing || r.status, 30)}`));

  if (mode === "preview") return console.log("\nPreview only. Run with --apply to update the jobs.");
  if (done) return console.log("\nAlready loaded. Run with --undo first to load it again.");

  const rec: Done = { appliedAt: new Date().toISOString(), changed: [] };
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN", active: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  await prisma.$transaction(async (t) => {
    for (const { job, price } of plans) {
      const cur = await t.project.findUniqueOrThrow({ where: { id: job.id }, select: { priceStatus: true, priceAmount: true, priceNote: true, scope: true } });
      rec.changed.push({ id: job.id, number: job.number, priceStatus: cur.priceStatus, priceAmount: cur.priceAmount?.toString() ?? null, priceNote: cur.priceNote, scope: cur.scope });
      await t.project.update({
        where: { id: job.id },
        data: {
          priceStatus: price.status, priceAmount: price.amount, priceNote: price.note,
          ...(price.description && !cur.scope?.trim() ? { scope: price.description } : {}),
        },
      });
    }
    await t.auditLog.create({ data: { userId: admin?.id ?? null, action: "import.workOrderPrices", entityType: "Setting", entityId: SETTING, summary: `Priced work order sheet loaded onto ${plans.length} jobs` } });
    await t.setting.create({ data: { key: SETTING, value: rec as unknown as Prisma.InputJsonValue } });
  }, { timeout: 600_000, maxWait: 30_000 });
  console.log(`\nDone: ${plans.length} jobs updated. See Reports → "Work order billing overview".`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }).finally(() => prisma.$disconnect());
}
