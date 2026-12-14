import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { addDays, isoDate, parseDate, today } from "@/lib/dates";
import { money, qty, sum } from "@/lib/money";
import { timeSearchWhere } from "@/lib/lookups";
import { Card, Drawer, Empty, Field, Options, PageHeader, Stat } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { TimeEntries } from "@/components/TimeEntries";
import { MultiPick } from "@/components/MultiPick";
import { addTimeAction, officeClockOutAction } from "@/app/actions/labour";
import { crewFlags } from "@/services/labour";
import Link from "next/link";
import { fmtDate } from "@/lib/dates";
import { clockDay } from "@/services/clockStatus";
import { ClockPill, PunchList, hoursText } from "@/components/ClockStatus";

const LIMIT = 3000;

export default async function TimesheetsPage({ searchParams }: { searchParams: Promise<{ week?: string; from?: string; to?: string; worker?: string | string[]; job?: string | string[]; filter?: string; q?: string }> }) {
  const user = await requireUser();
  const r = user.role;
  if (!can(r, "time.manage") && !can(r, "time.submit") && !can(r, "time.view")) {
    const { redirect } = await import("next/navigation");
    redirect("/forbidden");
  }
  const sp = await searchParams;
  const t0 = today();
  // Week picker (Mon–Sun). Default is this week unless a custom From/To is given.
  const monday = (dt: Date) => addDays(dt, -((dt.getUTCDay() + 6) % 7));
  const thisWeek = monday(t0);
  const pf = parseDate(sp.from ?? ""), pt = parseDate(sp.to ?? "");
  // A From/To that is exactly one Mon–Sun week stays in week mode.
  const isWeek = !!pf && !!pt && pf.getUTCDay() === 1 && isoDate(addDays(pf, 6)) === isoDate(pt);
  const custom = !sp.week && !!(sp.from || sp.to) && !isWeek;
  const weekStart = custom ? null : monday(parseDate(sp.week ?? "") ?? (isWeek ? pf! : t0));
  const from = weekStart ?? parseDate(sp.from ?? "") ?? addDays(t0, -13);
  const to = weekStart ? addDays(weekStart, 6) : parseDate(sp.to ?? "") ?? t0;
  const wk = weekStart ?? thisWeek;
  const params = (o: Record<string, string | string[] | undefined>) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(o)) for (const x of [v ?? []].flat()) if (x) u.append(k, x); return u.toString(); };
  const qs = (o: Record<string, string | string[] | undefined>) => "/timesheets?" + params(o);
  const many = (v?: string | string[]) => [v ?? []].flat().filter(Boolean);
  const workerIds = many(sp.worker), jobIds = many(sp.job);
  const weekHref = (w: Date) => qs({ week: isoDate(w), worker: sp.worker, job: sp.job, filter: sp.filter, q: sp.q });
  const short = (dt: Date) => dt.toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
  const pendingOnly = sp.filter === "pending";
  const q = (sp.q ?? "").trim();
  const keep = { worker: sp.worker, job: sp.job, filter: sp.filter, q: q || undefined };
  const [entries, workers, jobs, openClocks] = await Promise.all([
    prisma.timeEntry.findMany({
      where: { date: { gte: from, lte: to }, ...(workerIds.length ? { workerId: { in: workerIds } } : {}), ...(jobIds.length ? { projectId: { in: jobIds } } : {}), ...(pendingOnly ? { approvedAt: null } : {}), ...(q ? timeSearchWhere(q) : {}) },
      include: { worker: true, project: { select: { id: true, number: true, name: true, location: true } } },
      orderBy: [{ date: "desc" }, { worker: { name: "asc" } }],
      take: LIMIT + 1,
    }),
    // Everyone who has ever worked here, so past employees can be looked up too.
    prisma.worker.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, name: true, trade: true, active: true } }).then((ws) => ws.map((w) => ({ value: w.id, label: `${w.name}${w.active ? ` — ${w.trade}` : " (left)"}`, active: w.active }))),
    prisma.project.findMany({ where: { stage: { notIn: ["OPPORTUNITY", "UNDER_REVIEW", "ESTIMATING", "QUOTING", "READY_TO_SUBMIT", "SUBMITTED"] } }, orderBy: { number: "desc" }, select: { id: true, number: true, name: true, stage: true } }),
    clockDay(),
  ]);
  // Active employees with an app login who haven't clocked in today.
  const notIn = await prisma.worker.findMany({ where: { active: true, userId: { not: null }, id: { notIn: openClocks.map((c) => c.workerId) } }, select: { name: true }, orderBy: { name: "asc" } });
  const onNow = openClocks.filter((c) => c.on).length;
  const capped = entries.length > LIMIT;
  if (capped) entries.length = LIMIT;
  const flags = can(r, "time.manage") ? await crewFlags(from, to) : [];
  const showCost = false; // Hourly wages and per-entry labour cost are hidden from everyone.
  const canManage = can(r, "time.manage");
  const reg = sum(entries.map((e) => e.regularHours));
  // Weekly hours per person
  const days = weekStart ? [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(weekStart, i)) : [];
  const byWorker = new Map<string, { id: string; name: string; reg: number; ot: number; day: number[] }>();
  for (const e of entries) {
    const w = byWorker.get(e.workerId) ?? { id: e.workerId, name: e.worker.name, reg: 0, ot: 0, day: days.map(() => 0) };
    w.reg += Number(e.regularHours); w.ot += Number(e.overtimeHours);
    const i = days.findIndex((d) => isoDate(d) === isoDate(e.date));
    if (i >= 0) w.day[i] += Number(e.regularHours) + Number(e.overtimeHours);
    byWorker.set(e.workerId, w);
  }
  const people = [...byWorker.values()].sort((a, b) => a.name.localeCompare(b.name));
  const ot = sum(entries.map((e) => e.overtimeHours));
  // Hours by job: where the work was and who did it.
  const byJob = new Map<string, { id: string; label: string; location: string; people: Map<string, number>; hours: number; first: Date; last: Date }>();
  for (const e of entries) {
    const j = byJob.get(e.projectId) ?? { id: e.projectId, label: `${e.project.number} ${e.project.name}`, location: e.project.location ?? "", people: new Map(), hours: 0, first: e.date, last: e.date };
    const h = Number(e.regularHours) + Number(e.overtimeHours);
    j.hours += h; j.people.set(e.worker.name, (j.people.get(e.worker.name) ?? 0) + h);
    if (e.date < j.first) j.first = e.date; if (e.date > j.last) j.last = e.date;
    byJob.set(e.projectId, j);
  }
  const jobRows = [...byJob.values()].sort((a, b) => b.last.getTime() - a.last.getTime());

  return (
    <div className="space-y-6">
      <PageHeader title="Timesheets" subtitle={canManage ? "All time entries. Management can add missed entries, edit or delete with a reason, and approve. Every change is audited." : "Everyone's hours, week by week. View only."} actions={canManage ? (
        <Drawer label="Add missed entry" className="btn btn-primary" wide>
          <ActionForm action={addTimeAction} className="grid gap-3 sm:grid-cols-3">
            <Field label="Job *" className="sm:col-span-3"><select name="projectId" required className="input"><Options items={jobs.filter((j) => j.stage !== "CLOSED").map((j) => ({ value: j.id, label: `${j.number} ${j.name}` }))} empty="Choose…" /></select></Field>
            <Field label="Employee *"><select name="workerId" required className="input"><Options items={workers.filter((w) => w.active)} empty="Choose…" /></select></Field>
            <Field label="Date *"><input type="date" name="date" required defaultValue={isoDate(t0)} className="input" /></Field>
            <Field label="Cost code"><input name="costCode" className="input" /></Field>
            <Field label="Regular hours *"><input name="regularHours" required defaultValue="8" className="input" /></Field>
            <Field label="Overtime hours"><input name="overtimeHours" defaultValue="0" className="input" /></Field>
            <Field label="Description"><input name="description" className="input" /></Field>
            <div className="sm:col-span-3"><Submit>Add entry</Submit></div>
          </ActionForm>
        </Drawer>
      ) : undefined} />

      <Card title={`Today's clock-ins: ${onNow} clocked in, ${openClocks.length - onNow} clocked out`}>
        {openClocks.length === 0 ? <Empty>Nobody has clocked in today yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Status</th><th>Employee</th><th>Job now / last</th><th className="num">Clock-ins today</th><th>Times</th><th className="num">Hours</th><th /></tr></thead>
              <tbody>{openClocks.map((w) => {
                const last = w.current ?? w.punches[w.punches.length - 1];
                return (
                  <tr key={w.workerId} className={w.on ? "bg-emerald-50/60" : "bg-red-50/40"}>
                    <td><ClockPill on={w.on} /></td>
                    <td className="font-medium">{w.name}</td>
                    <td><Link className="link" href={`/jobs/${last.project.id}/labour`}>{last.project.number} {last.project.name}</Link></td>
                    <td className="num text-base font-semibold">{w.punches.length}</td>
                    <td><PunchList row={w} showJob={new Set(w.punches.map((p) => p.project.id)).size > 1} /></td>
                    <td className="num">{hoursText(w.hours)}</td>
                    <td>{w.current && can(r, "time.manage") ? (
                      <Drawer label="Clock out for them" className="btn btn-ghost btn-sm">
                        <ActionForm action={officeClockOutAction} className="space-y-3">
                          <input type="hidden" name="id" value={w.current.id} />
                          <p className="text-sm text-slate-600">Use this when someone left site without clocking out. It skips the site range check and is recorded in the audit trail.</p>
                          <Field label="Clock-out time (blank = now)"><input type="datetime-local" name="at" className="input" /></Field>
                          <Submit>Clock out {w.name}</Submit>
                        </ActionForm>
                      </Drawer>
                    ) : null}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
        {notIn.length ? <p className="mt-3 text-sm text-slate-600"><span className="font-medium text-slate-700">Not clocked in today ({notIn.length}):</span> {notIn.map((w) => w.name).join(", ")}</p> : null}
      </Card>

      <div className="card flex flex-wrap items-center gap-2 p-3">
        <Link className="btn btn-secondary px-4 py-2 text-lg" href={weekHref(addDays(wk, -7))} aria-label="Previous week">‹</Link>
        <Link className={"btn px-4 py-2 " + (weekStart ? "btn-primary" : "btn-secondary")} href={weekHref(wk)}>{short(wk)} – {short(addDays(wk, 6))}</Link>
        <Link className="btn btn-secondary px-4 py-2 text-lg" href={weekHref(addDays(wk, 7))} aria-label="Next week">›</Link>
        {isoDate(wk) !== isoDate(thisWeek) || !weekStart ? <Link className="btn btn-ghost btn-sm" href={weekHref(thisWeek)}>This week</Link> : null}
        {!weekStart ? <span className="ml-auto text-sm text-slate-600">Custom dates: {fmtDate(from)} – {fmtDate(to)}</span> : null}
      </div>

      <form className="card flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" name="from" defaultValue={isoDate(from)} className="input" /></Field>
        <Field label="To"><input type="date" name="to" defaultValue={isoDate(to)} className="input" /></Field>
        <Field label="Employees"><MultiPick name="worker" items={workers} selected={workerIds} all="All employees" /></Field>
        <Field label="Search"><input name="q" defaultValue={q} placeholder="Employee, job, address, client, notes…" className="input w-72" /></Field>
        <Field label="Jobs"><MultiPick name="job" items={jobs.map((j) => ({ value: j.id, label: `${j.number} ${j.name}` }))} selected={jobIds} all="All jobs" /></Field>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="filter" value="pending" defaultChecked={pendingOnly} /> Pending approval only</label>
        <button className="btn btn-secondary">Apply</button>
        <Link className="btn btn-ghost" href={qs({ from: isoDate(addDays(t0, -364)), to: isoDate(t0), ...keep })}>Last 12 months</Link>
        <Link className="btn btn-ghost" href={qs({ from: "2000-01-01", to: isoDate(t0), ...keep })}>All time</Link>
        {workerIds.length || jobIds.length || q || pendingOnly ? <Link className="btn btn-ghost" href={qs({ from: weekStart ? undefined : isoDate(from), to: weekStart ? undefined : isoDate(to), week: weekStart ? isoDate(weekStart) : undefined })}>Clear filters</Link> : null}
        <a className="btn btn-ghost" href={`/api/export/timesheets?${params({ from: isoDate(from), to: isoDate(to), worker: workerIds, job: jobIds, q: q || undefined })}`}>Export Excel</a>
      </form>

      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Entries" value={entries.length} />
        <Stat label="Regular hours" value={qty(reg)} />
        <Stat label="Overtime hours" value={qty(ot)} />
        <Stat label="Pending approval" value={entries.filter((e) => !e.approvedAt).length} />
      </div>

      <Card title={weekStart ? `Weekly hours: ${short(wk)} – ${short(addDays(wk, 6))}` : "Hours by employee"}>
        {people.length === 0 ? <Empty>No hours for this {weekStart ? "week" : "selection"}.</Empty> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Employee</th>{days.map((d) => <th key={d.toISOString()} className="num">{d.toLocaleDateString("en-CA", { weekday: "short", day: "numeric", timeZone: "UTC" })}</th>)}<th className="num">Regular</th><th className="num">OT</th><th className="num">Total</th></tr></thead>
              <tbody>
                {people.map((w) => (
                  <tr key={w.id}>
                    <td><Link className="link font-medium" href={qs({ week: weekStart ? isoDate(weekStart) : undefined, from: weekStart ? undefined : isoDate(from), to: weekStart ? undefined : isoDate(to), worker: w.id })}>{w.name}</Link></td>
                    {w.day.map((h, i) => <td key={i} className="num text-slate-600">{h ? qty(h) : "–"}</td>)}
                    <td className="num">{qty(w.reg)}</td><td className="num">{qty(w.ot)}</td><td className="num font-semibold">{qty(w.reg + w.ot)}</td>
                  </tr>
                ))}
              </tbody>
              {people.length > 1 ? <tfoot><tr className="font-semibold"><td>Total</td>{days.map((_, i) => <td key={i} className="num">{qty(sum(people.map((w) => w.day[i])))}</td>)}<td className="num">{qty(reg)}</td><td className="num">{qty(ot)}</td><td className="num">{qty(Number(reg) + Number(ot))}</td></tr></tfoot> : null}
            </table>
          </div>
        )}
        {sp.worker ? <p className="mt-2 text-sm"><Link className="link" href={qs({ week: weekStart ? isoDate(weekStart) : undefined, from: weekStart ? undefined : isoDate(from), to: weekStart ? undefined : isoDate(to) })}>Show everyone</Link></p> : null}
      </Card>

      {jobRows.length ? (
        <Card title={`Hours by job (${jobRows.length})`}>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Job</th><th>Location</th><th>Who worked</th><th>Dates</th><th className="num">Hours</th></tr></thead>
              <tbody>{jobRows.map((j) => (
                <tr key={j.id}>
                  <td><Link className="link font-medium" href={`/jobs/${j.id}`}>{j.label}</Link></td>
                  <td className="text-slate-600">{j.location || "—"}</td>
                  <td className="text-sm">{[...j.people.entries()].sort((a, b) => b[1] - a[1]).map(([n, h]) => `${n} (${qty(h)})`).join(", ")}</td>
                  <td className="whitespace-nowrap text-xs">{isoDate(j.first) === isoDate(j.last) ? fmtDate(j.first) : `${fmtDate(j.first)} – ${fmtDate(j.last)}`}</td>
                  <td className="num font-semibold">{qty(j.hours)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {flags.length ? (
        <Card title={`Service call crews to check (${flags.length})`}>
          <ul className="space-y-2 text-sm">{flags.map((f, i) => (
            <li key={i} className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-amber-900">
              <span className="whitespace-nowrap font-semibold">{f.kind === "NO_HOURS" ? "Co-worker, no hours" : "Co-worker stayed late"}:</span>
              <span>{f.text} <Link href={`/jobs/${f.projectId}/labour`} className="link">Open job</Link></span>
            </li>
          ))}</ul>
        </Card>
      ) : null}

      {capped ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Showing the newest {LIMIT.toLocaleString()} entries only, so totals are partial. Narrow the dates or search, or use Export Excel for everything.</p> : null}
      <Card title="Time entries">
        {entries.length === 0 ? <Empty>No entries for this selection.</Empty> : <TimeEntries rows={entries} canManage={canManage} showCost={showCost} showProject formId="approve-timesheets" />}
      </Card>
    </div>
  );
}
