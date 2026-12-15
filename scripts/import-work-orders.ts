/**
 * One-time import of the old Work Order sheet (Google Form responses).
 *
 *   npm run import:work-orders              preview only, changes nothing
 *   npm run import:work-orders -- --apply   load the work orders
 *   npm run import:work-orders -- --undo    remove everything this import added
 *
 * Each work order number (VOLT-WO-000123) becomes one service job with just its number and name
 * (client and address). No descriptions or visit details are copied.
 * Jobs are grouped under their client (Clients & Suppliers), so all of Dynacare's numbers show on Dynacare.
 * Spellings of the same client ("dyna care", "Dynacare H/O") are put together; the preview lists every group.
 * Rows without a usable number become their own job numbered NO-WO-0001 …; an admin tags the
 * real number later from the job page. Nothing is matched against the past-timesheet jobs.
 * --apply also switches new jobs to VOLT-WO-000xxx numbering, continuing after the highest number.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient, Prisma } from "@prisma/client";

const prisma = new PrismaClient();
const SETTING = "import.workOrders";
const PREFIX = "VOLT-WO";

type Row = { ts: string | null; client: string; address: string; status: string; work: string; parking: string; date: string | null; crew: string; time: string; material: string; attachments: string; wo: string };
type Done = { appliedAt: string; createdProjectIds: string[]; createdOrgIds: string[]; jobs: number; untagged: number; previousSettings: Record<string, unknown> };

const pad = (n: number, w: number) => String(n).padStart(w, "0");
export function woNumber(raw: string): number | null {
  const m = raw.toUpperCase().match(/VOLT\s*-?\s*WO\s*-?\s*0*(\d{1,7})/);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}
const day = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function load(): Row[] {
  return JSON.parse(readFileSync(join(__dirname, "data", "work-orders.json"), "utf8")).rows;
}

function plan(rows: Row[]) {
  const groups = new Map<number, Row[]>();
  const untagged: Row[] = [];
  for (const r of rows) {
    const n = woNumber(r.wo);
    if (n) groups.set(n, [...(groups.get(n) ?? []), r]);
    else untagged.push(r);
  }
  const byDate = (a: Row, b: Row) => (a.date ?? a.ts ?? "").localeCompare(b.date ?? b.ts ?? "");
  const jobs = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([n, rs]) => ({ number: `${PREFIX}-${pad(n, 6)}`, rows: rs.sort(byDate) }));
  return { jobs, untagged: untagged.sort(byDate), max: Math.max(0, ...groups.keys()) };
}

// ── Clients: one per real client, whatever the spelling ──
const DROP = /(headoffice|ho|contracting|contractor|contractors|services|service|ltd|inc|limited|corp)$/;
export function clientKey(name: string) {
  let k = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (let i = 0; i < 2; i++) k = k.replace(DROP, "");
  return k.replace(/kitchens$/, "kitchen");
}
const FIRST_NAMES = new Set(["george", "randy", "scott", "peter", "andy", "angelo", "frances", "paul", "john", "mike", "michael", "frank", "tony", "jim", "dave", "david", "steven", "robert", "chris", "joe", "sam", "nick", "maria", "anna"]);
function lev(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
/** Group client spellings. Big clients (3+ rows) absorb names that contain them or are 1-2 letters off. */
export function groupClients(names: string[]) {
  const count = new Map<string, number>();
  const spellings = new Map<string, Map<string, number>>();
  for (const n of names) {
    const k = clientKey(n);
    if (!k) continue;
    count.set(k, (count.get(k) ?? 0) + 1);
    const sp = spellings.get(k) ?? new Map<string, number>();
    sp.set(n.trim(), (sp.get(n.trim()) ?? 0) + 1);
    spellings.set(k, sp);
  }
  const big = [...count.entries()].filter(([k, c]) => c >= 3 && k.length >= 4).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const near = (b: string, k: string) => b.length >= 6 && Math.abs(b.length - k.length) <= 2 && lev(b, k) <= 2;
  const inside = (b: string, k: string) => b.length >= 6 && !FIRST_NAMES.has(b) && k.includes(b);
  // Big clients spelled two ways (Nameres / Namares) become one; the more used spelling wins.
  const head = new Map<string, string>();
  for (const b of big) head.set(b, [...head.keys()].find((h) => head.get(h) === h && near(h, b)) ?? b);
  const target = new Map<string, string>();
  for (const k of count.keys()) {
    const hit = head.get(k) ?? big.find((b) => head.get(b) === b && b !== k && (inside(b, k) || near(b, k)));
    target.set(k, hit ? head.get(hit) ?? hit : k);
  }
  // Display name: the most used spelling in the group.
  const display = new Map<string, string>();
  const members = new Map<string, Set<string>>();
  for (const [k, t] of target) {
    const m = members.get(t) ?? new Set<string>();
    for (const n of spellings.get(k)!.keys()) m.add(n);
    members.set(t, m);
  }
  for (const [t, m] of members) {
    const all = [...m].map((n) => [n, spellings.get(clientKey(n))?.get(n) ?? 0] as const).sort((a, b) => b[1] - a[1]);
    display.set(t, all[0][0]);
  }
  const groups = new Map<string, string[]>();
  for (const [t, m] of members) groups.set(display.get(t)!, [...m]);
  return { of: (name: string) => { const k = clientKey(name); return k ? display.get(target.get(k)!)! : null; }, groups };
}

function jobFields(rows: Row[]) {
  const last = rows[rows.length - 1];
  const client = rows.map((r) => r.client).find(Boolean) ?? "";
  const address = rows.map((r) => r.address).find(Boolean) ?? "";
  const name = clip(client && address && client.toLowerCase() !== address.toLowerCase() ? `${client} - ${address}` : client || address || "Work order", 200);
  const lastDay = day(last.date) ?? (last.ts ? new Date(last.ts) : new Date());
  const open = last.status.toLowerCase() === "not complete" && Date.now() - lastDay.getTime() < 60 * 86_400_000;
  return {
    client, name, location: address || null,
    startDate: day(rows[0].date), finishDate: day(last.date),
    stage: open ? ("EXECUTION" as const) : ("CLOSED" as const),
    closeReason: open ? null : ("COMPLETED" as const),
    closedAt: open ? null : lastDay,
  };
}

async function main() {
  const mode = process.argv.includes("--apply") ? "apply" : process.argv.includes("--undo") ? "undo" : "preview";
  const done = await prisma.setting.findUnique({ where: { key: SETTING } });

  if (mode === "undo") {
    if (!done) return console.log("Nothing to undo: the work order sheet hasn't been imported.");
    const rec = done.value as unknown as Done;
    await prisma.$transaction(async (t) => {
      await t.stageHistory.deleteMany({ where: { projectId: { in: rec.createdProjectIds } } });
      await t.project.deleteMany({ where: { id: { in: rec.createdProjectIds } } });
      await t.organization.deleteMany({ where: { id: { in: rec.createdOrgIds }, clientProjects: { none: {} }, purchaseOrders: { none: {} } } });
      for (const [key, value] of Object.entries(rec.previousSettings)) {
        if (value === null) await t.setting.deleteMany({ where: { key } });
        else await t.setting.upsert({ where: { key }, create: { key, value: value as Prisma.InputJsonValue }, update: { value: value as Prisma.InputJsonValue } });
      }
      await t.setting.delete({ where: { key: SETTING } });
    }, { timeout: 120_000 });
    return console.log(`Removed ${rec.jobs} jobs and ${rec.createdOrgIds.length} clients from the work order sheet. Numbering is back to how it was.`);
  }

  const rows = load();
  const p = plan(rows);
  const clients = groupClients([...p.jobs.flatMap((j) => j.rows), ...p.untagged].map((r) => r.client).filter(Boolean));
  const existing = new Set((await prisma.project.findMany({ where: { number: { in: p.jobs.map((j) => j.number) } }, select: { number: true } })).map((x) => x.number));
  console.log(`Work order sheet: ${rows.length} rows.`);
  console.log(`  ${p.jobs.length} work orders (${PREFIX}-000001 to ${PREFIX}-${pad(p.max, 6)})${existing.size ? `; ${existing.size} already in the app are left as they are` : ""}.`);
  console.log(`  ${p.untagged.length} rows without a usable number: each becomes its own job (NO-WO-0001 …) to tag later.`);
  console.log(`  ${clients.groups.size} clients. New jobs will be numbered from ${PREFIX}-${pad(p.max + 1, 6)}.`);
  if (mode === "preview") {
    const jobsPer = new Map<string, number>();
    for (const j of [...p.jobs.map((j) => j.rows), ...p.untagged.map((r) => [r])]) {
      const c = clients.of(j.map((r) => r.client).find(Boolean) ?? "");
      if (c) jobsPer.set(c, (jobsPer.get(c) ?? 0) + 1);
    }
    console.log("\nClients (jobs) and the spellings put together:");
    for (const [name, n] of [...jobsPer.entries()].sort((a, b) => b[1] - a[1])) {
      const sp = clients.groups.get(name)!.filter((x) => x !== name);
      console.log(`  ${String(n).padStart(3)}  ${name}${sp.length ? `   <- ${sp.join(" | ")}` : ""}`);
    }
    console.log("\nRows without a number:");
    for (const r of p.untagged) console.log(`  ${r.date ?? "?"}  ${clip(r.client || r.address, 40).padEnd(40)}  ${clip(r.wo || "(blank)", 40)}`);
    return console.log("\nPreview only. Run with --apply to load it.");
  }
  if (done) return console.log("Already imported. Run with --undo first to load it again.");

  const admin = await prisma.user.findFirst({ where: { role: "ADMIN", active: true }, orderBy: { createdAt: "asc" } });
  const now = new Date();
  const rec: Done = { appliedAt: now.toISOString(), createdProjectIds: [], createdOrgIds: [], jobs: 0, untagged: 0, previousSettings: {} };

  await prisma.$transaction(async (t) => {
    const orgs = new Map<string, string>();
    for (const o of await t.organization.findMany({ where: { type: "CLIENT" }, select: { id: true, name: true } })) orgs.set(o.name.toLowerCase(), o.id);
    const orgFor = async (raw: string) => {
      const name = raw ? clients.of(raw) : null;
      if (!name) return null;
      const known = orgs.get(name.toLowerCase());
      if (known) return known;
      const o = await t.organization.create({ data: { name: clip(name, 200), type: "CLIENT", notes: "Added from the old work order sheet." }, select: { id: true } });
      orgs.set(name.toLowerCase(), o.id);
      rec.createdOrgIds.push(o.id);
      return o.id;
    };
    const addJob = async (number: string, rs: Row[]) => {
      if (await t.project.findUnique({ where: { number }, select: { id: true } })) return;
      const { client, ...f } = jobFields(rs);
      const project = await t.project.create({
        data: { number, jobType: "SERVICE", holdbackPercent: 0, awardedAt: f.startDate, clientId: await orgFor(client), siteContactName: client || null, description: "From the old work order sheet.", ...f },
        select: { id: true },
      });
      await t.stageHistory.create({ data: { projectId: project.id, toStage: f.stage, byId: admin?.id ?? null, note: "Imported from the old work order sheet" } });
      rec.createdProjectIds.push(project.id);
      rec.jobs++;
    };
    for (const j of p.jobs) await addJob(j.number, j.rows);
    let k = 0;
    for (const r of p.untagged) {
      let number: string;
      do number = `NO-WO-${pad(++k, 4)}`; while (await t.project.findUnique({ where: { number }, select: { id: true } }));
      await addJob(number, [r]);
      rec.untagged++;
    }
    // Continue the office's own numbering.
    for (const key of ["numbering.workOrderPrefix", "numbering.workOrderStyle"]) {
      rec.previousSettings[key] = (await t.setting.findUnique({ where: { key } }))?.value ?? null;
    }
    await t.setting.upsert({ where: { key: "numbering.workOrderPrefix" }, create: { key: "numbering.workOrderPrefix", value: PREFIX }, update: { value: PREFIX } });
    await t.setting.upsert({ where: { key: "numbering.workOrderStyle" }, create: { key: "numbering.workOrderStyle", value: "continuous" }, update: { value: "continuous" } });
    await t.$executeRaw`INSERT INTO "Counter" ("key", "value") VALUES ('wo:all', ${p.max}) ON CONFLICT ("key") DO UPDATE SET "value" = GREATEST("Counter"."value", ${p.max})`;
    await t.setting.create({ data: { key: SETTING, value: rec as unknown as Prisma.InputJsonValue } });
  }, { timeout: 600_000, maxWait: 30_000 });

  console.log(`\nDone: ${rec.jobs} jobs added (${rec.untagged} without a number, shown as NO-WO-…) under ${rec.createdOrgIds.length} new clients. New jobs start at ${PREFIX}-${pad(p.max + 1, 6)}.`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }).finally(() => prisma.$disconnect());
}
