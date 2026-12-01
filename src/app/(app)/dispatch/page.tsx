import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { addDays, isoDate, parseDate, today } from "@/lib/dates";
import { PageHeader } from "@/components/ui";
import { DispatchBoard } from "@/components/DispatchBoard";

export const metadata = { title: "Dispatch Board" };

export default async function DispatchPage({ searchParams }: { searchParams: Promise<{ from?: string; weekend?: string }> }) {
  await requireUser("labour.schedule");
  const sp = await searchParams;
  const t0 = today();
  const monday = (d: Date) => addDays(d, -((d.getUTCDay() + 6) % 7));
  const start = monday(parseDate(sp.from ?? "") ?? t0);
  const weekend = sp.weekend === "1";
  const days = Array.from({ length: weekend ? 7 : 5 }, (_, i) => addDays(start, i));
  const end = addDays(start, 7);
  const [assignments, workers, jobs, offs] = await Promise.all([
    prisma.labourAssignment.findMany({ where: { date: { gte: start, lt: end } }, orderBy: [{ date: "asc" }, { startTime: "asc" }] }),
    prisma.worker.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, trade: true } }),
    prisma.project.findMany({ where: { stage: { in: ["ACTIVATION", "EXECUTION", "CLOSEOUT"] }, mergedIntoId: null }, select: { id: true, number: true, name: true, location: true, siteContactName: true, pendingReview: true, jobType: true, client: { select: { name: true } } } }),
    prisma.timeOff.findMany({ where: { status: { in: ["APPROVED", "PENDING"] }, startDate: { lt: end }, endDate: { gte: start } } }),
  ]);
  const label = (j: (typeof jobs)[number]) => [j.client?.name ?? j.siteContactName ?? j.name, j.location].filter(Boolean).join(" · ") || `${j.number} ${j.name}`;
  const jobList = jobs.map((j) => ({ id: j.id, number: j.number, label: label(j), review: j.pendingReview, type: j.jobType ?? "" })).sort((a, b) => a.label.localeCompare(b.label));
  const byId = new Map(jobList.map((j) => [j.id, j]));
  const shifts = assignments.map((a) => ({
    id: a.id, workerId: a.workerId, projectId: a.projectId, date: isoDate(a.date), start: a.startTime, end: a.endTime, hours: Number(a.hours),
    published: !!a.publishedAt, label: byId.get(a.projectId)?.label ?? "Job",
  }));
  const offList = offs.map((o) => ({ workerId: o.workerId, from: isoDate(o.startDate), to: isoDate(o.endDate), pending: o.status === "PENDING", partial: o.startTime ? `${o.startTime}–${o.endTime ?? ""}` : null }));
  const qs = (o: Record<string, string | undefined>) => "/dispatch?" + new URLSearchParams(Object.entries({ from: isoDate(start), weekend: weekend ? "1" : undefined, ...o }).filter(([, v]) => v) as [string, string][]).toString();
  const fmt = (d: Date) => d.toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <div className="space-y-4">
      <PageHeader title="Dispatch Board" subtitle="Drag jobs onto electricians. Shifts start as drafts; publish when the week is ready." actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link href={qs({ from: isoDate(addDays(start, -7)) })} className="btn btn-secondary" aria-label="Previous week">‹</Link>
          <Link href={qs({ from: isoDate(monday(t0)) })} className="btn btn-secondary">This week</Link>
          <Link href={qs({ from: isoDate(addDays(start, 7)) })} className="btn btn-secondary" aria-label="Next week">›</Link>
          <span className="text-sm font-medium text-slate-700">{fmt(start)} – {fmt(addDays(start, 6))}</span>
          <Link href={qs({ weekend: weekend ? undefined : "1" })} className="btn btn-secondary">{weekend ? "Hide weekend" : "Show weekend"}</Link>
        </div>
      } />
      <DispatchBoard key={`${isoDate(start)}-${weekend}`} days={days.map(isoDate)} weekEndIso={isoDate(addDays(start, 6))} todayIso={isoDate(t0)} workers={workers} jobs={jobList} shifts={shifts} offs={offList} defaults={{ start: "07:00", end: "15:30", breakMin: 30 }} />
    </div>
  );
}
