/**
 * One-time import of past hours from the old Digital Time Sheet (Google Form responses).
 *
 *   npm run import:past-hours              preview only, changes nothing
 *   npm run import:past-hours -- --apply   load the hours
 *   npm run import:past-hours -- --undo    remove everything this import added
 *
 * Hours only: every entry is regular time with no wage and no labour cost (rates and cost are 0).
 * Entries are marked source IMPORT. People who are not already employees are added as inactive
 * employees with no login. Sites that do not match an existing job become closed past jobs (PAST-0001 ...).
 * If a person already has hours in the app on a day, the app wins and the old sheet's entry for that day is skipped.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const SETTING = "import.pastTimesheets";
const SOURCE = "IMPORT";

type Site = { ref: string; name: string; location: string | null; first: string; last: string };
type Data = { source: string; people: string[]; sites: Site[]; entries: [number, number, string, number, string, string, string][] };
type Record = { appliedAt: string; createdWorkerIds: string[]; createdProjectIds: string[]; entries: number; hours: number };

const SUFFIX: { [k: string]: string } = {
  drive: "dr", avenue: "ave", av: "ave", road: "rd", street: "st", crescent: "cres", crest: "cres", crst: "cres", cr: "cres",
  boulevard: "blvd", court: "ct", place: "pl", gardens: "gdns", terrace: "ter", heights: "hts", west: "w", east: "e",
};

/** Comparable form of a job name or address: lower case, no punctuation, no unit, no city, short street suffixes. */
export function siteKey(s: string | null | undefined): string {
  if (!s) return "";
  let a = s.toLowerCase().replace(/[’']/g, "").replace(/(\d):(\d)/g, "$1$2");
  a = a.replace(/\(.*?\)/g, " ").split(",")[0].replace(/\bunit\b.*$/, " ").replace(/#.*$/, " ");
  return (a.match(/[a-z0-9]+/g) ?? []).map((w) => SUFFIX[w] ?? w).join(" ");
}
export const personKey = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z]+/g, " ").trim();

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fmtH = (n: number) => n.toLocaleString("en-CA", { maximumFractionDigits: 2 });

function load(): Data {
  return JSON.parse(readFileSync(join(__dirname, "data", "past-timesheets.json"), "utf8"));
}

async function plan(data: Data) {
  const workers = await prisma.worker.findMany({ select: { id: true, name: true, active: true } });
  const byName = new Map<string, { id: string; name: string; active: boolean }>();
  for (const w of workers.sort((a, b) => Number(a.active) - Number(b.active))) byName.set(personKey(w.name), w); // active wins
  const people = data.people.map((name) => ({ name, existing: byName.get(personKey(name)) ?? null }));

  const projects = await prisma.project.findMany({ where: { mergedIntoId: null }, select: { id: true, number: true, name: true, location: true, stage: true, updatedAt: true } });
  const byKey = new Map<string, (typeof projects)[number]>();
  for (const p of projects.sort((a, b) => Number(b.stage === "CLOSED") - Number(a.stage === "CLOSED") || a.updatedAt.getTime() - b.updatedAt.getTime())) {
    for (const k of [siteKey(p.name), siteKey(p.location)]) if (k) byKey.set(k, p); // open and most recent win
  }
  const sites = data.sites.map((s) => {
    const keys = [siteKey(s.name), siteKey(s.location)].filter((k) => k && (/^\d/.test(k) ? k.split(" ").length >= 2 : true));
    const existing = keys.map((k) => byKey.get(k)).find(Boolean) ?? null;
    return { ...s, existing };
  });
  // Days a person already has hours in the app (clocked or entered): the app's record wins, so the old sheet's entry is skipped.
  const ids = people.map((p) => p.existing?.id).filter((x): x is string => !!x);
  const have = ids.length ? await prisma.timeEntry.findMany({ where: { workerId: { in: ids }, source: { not: SOURCE } }, select: { workerId: true, date: true } }) : [];
  const busy = new Set(have.map((h) => `${h.workerId}|${h.date.toISOString().slice(0, 10)}`));
  const overlaps = (e: Data["entries"][number]) => { const w = people[e[0]].existing; return !!w && busy.has(`${w.id}|${e[2]}`); };
  return { people, sites, overlaps };
}

async function preview() {
  const data = load();
  const done = await prisma.setting.findUnique({ where: { key: SETTING } });
  const { people, sites, overlaps } = await plan(data);
  const skipped = data.entries.filter(overlaps);
  const hoursBy = (i: number, col: 0 | 1) => data.entries.filter((e) => e[col] === i).reduce((s, e) => s + e[3], 0);
  const total = data.entries.reduce((s, e) => s + e[3], 0);

  console.log(`\n${data.source}`);
  console.log(`${data.entries.length} entries, ${fmtH(total)} hours, ${people.length} people, ${sites.length} sites.`);
  if (skipped.length) console.log(`${skipped.length} entries (${fmtH(skipped.reduce((s, e) => s + e[3], 0))} h) will be skipped: that person already has hours in the app on that day.`);
  if (done) console.log(`\nALREADY IMPORTED on ${(done.value as Record).appliedAt}. Run with --undo to remove it.`);

  console.log(`\nPeople matched to an existing employee (${people.filter((p) => p.existing).length}):`);
  people.forEach((p, i) => p.existing && console.log(`  ${p.name}  ->  ${p.existing.name}${p.existing.active ? "" : " (inactive)"}   ${fmtH(hoursBy(i, 0))} h`));
  console.log(`\nPeople to add as inactive employees with no login (${people.filter((p) => !p.existing).length}):`);
  people.forEach((p, i) => !p.existing && console.log(`  ${p.name}   ${fmtH(hoursBy(i, 0))} h`));

  console.log(`\nSites matched to an existing job (${sites.filter((s) => s.existing).length}):`);
  sites.forEach((s, i) => s.existing && console.log(`  ${s.name}  ->  ${s.existing.number} ${s.existing.name}   ${fmtH(hoursBy(i, 1))} h`));
  const created = sites.filter((s) => !s.existing);
  console.log(`\nSites to add as closed past jobs: ${created.length}`);
  const recent = sites.filter((s, i) => !s.existing && hoursBy(i, 1) > 0 && s.last >= "2026-11-15");
  if (recent.length) {
    console.log(`  Of these, worked on since Nov 15 (you may want to reopen them or add the job first):`);
    recent.forEach((s) => console.log(`    ${s.name}  (last day ${s.last})`));
  }
  console.log(`\nNothing was changed. Run with --apply to import.`);
}

async function apply() {
  const data = load();
  if (await prisma.setting.findUnique({ where: { key: SETTING } })) throw new Error("Already imported. Run with --undo first if you want to import again.");
  const { people, sites, overlaps } = await plan(data);
  const entries = data.entries.filter((e) => !overlaps(e));
  const total = Math.round(entries.reduce((s, e) => s + e[3], 0) * 100) / 100;
  const now = new Date();

  const rec = await prisma.$transaction(async (t) => {
    const workerIds: string[] = [];
    const createdWorkerIds: string[] = [];
    for (const p of people) {
      if (p.existing) { workerIds.push(p.existing.id); continue; }
      const w = await t.worker.create({ data: { name: p.name, trade: "Past employee (imported)", regularRate: 0, overtimeRate: 0, active: false } });
      workerIds.push(w.id);
      createdWorkerIds.push(w.id);
    }
    const projectIds: string[] = [];
    const createdProjectIds: string[] = [];
    const prev = await t.project.findMany({ where: { number: { startsWith: "PAST-" } }, select: { number: true } });
    let n = Math.max(0, ...prev.map((p) => Number(p.number.slice(5)) || 0));
    for (const s of sites) {
      if (s.existing) { projectIds.push(s.existing.id); continue; }
      n += 1;
      const p = await t.project.create({
        data: {
          number: `PAST-${String(n).padStart(4, "0")}`, name: s.name, location: s.location, jobType: "SMALL_JOB",
          description: "Past job imported from the Digital Time Sheet.", stage: "CLOSED", closeReason: "COMPLETED",
          closeNote: "Imported past job", closedAt: day(s.last), startDate: day(s.first), finishDate: day(s.last),
        },
      });
      projectIds.push(p.id);
      createdProjectIds.push(p.id);
    }
    const rows = entries.map(([pi, si, date, hours, start, end, note]) => ({
      workerId: workerIds[pi], projectId: projectIds[si], date: day(date), regularHours: hours, overtimeHours: 0,
      regularRate: 0, overtimeRate: 0, cost: 0, source: SOURCE, approvedAt: now,
      description: [`Digital Time Sheet ${start}–${end}`, note].filter(Boolean).join(" · "),
    }));
    for (let i = 0; i < rows.length; i += 1000) await t.timeEntry.createMany({ data: rows.slice(i, i + 1000) });
    const r: Record = { appliedAt: now.toISOString(), createdWorkerIds, createdProjectIds, entries: rows.length, hours: total };
    await t.setting.create({ data: { key: SETTING, value: r } });
    await t.auditLog.create({ data: { action: "import", entityType: "TimeEntry", entityId: SETTING, summary: `Imported ${rows.length} past time entries (${fmtH(total)} h) from the Digital Time Sheet; added ${createdWorkerIds.length} inactive employees and ${createdProjectIds.length} closed past jobs` } });
    return r;
  }, { timeout: 300000, maxWait: 20000 });
  console.log(`Imported ${rec.entries} entries, ${fmtH(rec.hours)} hours. Added ${rec.createdWorkerIds.length} inactive employees and ${rec.createdProjectIds.length} closed past jobs.`);
  console.log(`To remove it all: npm run import:past-hours -- --undo`);
}

/** Ids among `ids` that any other table in the database still points at (imported time entries aside). */
async function inUse(table: "Project" | "Worker", ids: string[]): Promise<Set<string>> {
  const used = new Set<string>();
  if (!ids.length) return used;
  const refs = await prisma.$queryRawUnsafe<{ tbl: string; col: string }[]>(
    `SELECT c.conrelid::regclass::text AS tbl, a.attname AS col FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
      WHERE c.contype = 'f' AND c.confrelid = '"${table}"'::regclass`,
  );
  for (const { tbl, col } of refs) {
    const extra = tbl === '"TimeEntry"' ? ` AND source <> '${SOURCE}'` : "";
    const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT DISTINCT "${col}" AS id FROM ${tbl} WHERE "${col}" = ANY ($1::text[])${extra}`, ids);
    for (const r of rows) used.add(r.id);
  }
  return used;
}

async function undo() {
  const s = await prisma.setting.findUnique({ where: { key: SETTING } });
  if (!s) throw new Error("Nothing to undo: the past timesheet import has not been applied.");
  const rec = s.value as Record;
  const removed = await prisma.$transaction(async (t) => {
    const del = await t.timeEntry.deleteMany({ where: { source: SOURCE } });
    await t.setting.delete({ where: { key: SETTING } });
    await t.auditLog.create({ data: { action: "import.undo", entityType: "TimeEntry", entityId: SETTING, summary: `Removed ${del.count} imported past time entries` } });
    return del.count;
  }, { timeout: 300000, maxWait: 20000 });
  // Jobs and employees the import added go too, unless anything else in the app points at them now.
  const usedJobs = await inUse("Project", rec.createdProjectIds);
  const usedPeople = await inUse("Worker", rec.createdWorkerIds);
  for (const w of await prisma.worker.findMany({ where: { id: { in: rec.createdWorkerIds }, userId: { not: null } }, select: { id: true } })) usedPeople.add(w.id);
  const jobs = rec.createdProjectIds.filter((id) => !usedJobs.has(id));
  const staff = rec.createdWorkerIds.filter((id) => !usedPeople.has(id));
  await prisma.$transaction(async (t) => {
    await t.project.deleteMany({ where: { id: { in: jobs } } });
    await t.worker.deleteMany({ where: { id: { in: staff } } });
  });
  const kept = [
    ...(await prisma.project.findMany({ where: { id: { in: [...usedJobs] } }, select: { number: true, name: true } })).map((p) => `job ${p.number} ${p.name}`),
    ...(await prisma.worker.findMany({ where: { id: { in: [...usedPeople] } }, select: { name: true } })).map((w) => `employee ${w.name}`),
  ];
  console.log(`Removed ${removed} imported entries, ${jobs.length} past jobs and ${staff.length} imported employees.`);
  if (kept.length) console.log(`Kept because they have been used since:\n  ${kept.join("\n  ")}`);
}

const arg = process.argv[2];
(arg === "--apply" ? apply() : arg === "--undo" ? undo() : preview())
  .then(() => prisma.$disconnect())
  .catch(async (e) => { console.error(e.message ?? e); await prisma.$disconnect(); process.exit(1); });
