import Link from "next/link";
import clsx from "clsx";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { money } from "@/lib/money";
import { Badge, Card, Empty, Stat } from "@/components/ui";
import { jobLifeline, type TimelineEvent } from "@/services/tracker";

export const metadata = { title: "Job life line" };

const KINDS: { key: TimelineEvent["kind"] | "all"; label: string }[] = [
  { key: "all", label: "Everything" },
  { key: "material", label: "Material" },
  { key: "delivery", label: "Office deliveries" },
  { key: "labour", label: "Labour" },
  { key: "workorder", label: "Work orders" },
  { key: "change", label: "Change orders" },
  { key: "billing", label: "Billing" },
  { key: "update", label: "Site updates" },
];
const DOT: Record<TimelineEvent["kind"], string> = {
  material: "bg-orange-500", delivery: "bg-amber-500", labour: "bg-blue-500", workorder: "bg-emerald-500", change: "bg-purple-500", billing: "bg-teal-600", update: "bg-slate-500", doc: "bg-slate-400", job: "bg-slate-900",
};
const h = (n: number) => `${Math.round(n * 10) / 10} h`;

export default async function Lifeline({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser("jobs.view");
  const { id } = await params;
  const show = (await searchParams).show ?? "all";
  const d = await jobLifeline(user, id);
  const p = d.project;
  const events = show === "all" ? d.timeline : d.timeline.filter((e) => e.kind === show);
  const counts = new Map<string, number>();
  d.timeline.forEach((e) => counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1));
  const billLabel = d.billing.sheet === "BILLED" ? "Billed" : d.billing.sheet === "READY" ? "Ready to bill" : d.billing.sheet === "CANCELLED" ? "Cancelled" : d.billing.invoiced ? "Invoiced" : "Not billed";

  return (
    <div className="space-y-4">
      <div>
        <Link href="/tracker" className="link text-sm">← Job Tracker</Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{p.client?.name ?? p.siteContactName ?? p.name}</h1>
          <Badge tone={d.status.tone}>{d.status.label}</Badge>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
          {!p.pendingReview ? <span className="font-mono">{p.number}</span> : null}
          {p.location ? <span>{p.location}</span> : null}
          {p.client?.name && p.name !== p.client.name ? <span>{p.name}</span> : null}
          {p.projectManager ? <span>PM: {p.projectManager.name}</span> : null}
          {p.siteContactName ? <span>Site: {p.siteContactName}{p.siteContactPhone ? ` · ${p.siteContactPhone}` : ""}</span> : null}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link href={`/jobs/${p.id}`} className="btn btn-secondary btn-sm">Open job</Link>
          <Link href={`/jobs/${p.id}/documents`} className="btn btn-secondary btn-sm">All documents</Link>
          <Link href={`/materials?tab=received&job=${p.id}`} className="btn btn-secondary btn-sm">Material page</Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Material requests" value={d.mat.requests} sub={`${d.mat.open} open · ${d.mat.received} received${d.mat.cancelled ? ` · ${d.mat.cancelled} cancelled` : ""}`} tone={d.mat.open ? "amber" : undefined} />
        <Stat label="Office / pickups" value={d.mat.officeDeliveries + d.mat.pickups} sub={`${d.mat.officeDeliveries} delivered to office · ${d.mat.pickups} picked up`} />
        <Stat label="Material ordered (POs)" value={money(d.mat.poTotal)} sub={`${d.mat.poCount} PO${d.mat.poCount === 1 ? "" : "s"}${d.mat.poOpen ? ` · ${d.mat.poOpen} not received` : ""}`} />
        <Stat label="Labour so far" value={h(d.labour.hours)} sub={`${d.labour.days} day${d.labour.days === 1 ? "" : "s"} · ${d.labour.workers.length} people${d.labour.ot ? ` · ${h(d.labour.ot)} OT` : ""}`} />
        <Stat label="Change orders" value={d.changes.count} sub={`${money(d.changes.approved)} approved${d.changes.pending ? ` · ${d.changes.pending} pending` : ""}`} />
        <Stat label="Billing" value={billLabel} sub={[d.billing.qb ? `QB #${d.billing.qb}` : null, d.billing.invoiced ? `${money(d.billing.invoiced)} invoiced` : null, d.billing.paid ? `${money(d.billing.paid)} paid` : null].filter(Boolean).join(" · ") || undefined} tone={billLabel === "Billed" ? "green" : billLabel === "Cancelled" ? "red" : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <Card title="Life line" bodyClass="p-0">
          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-4 py-3">
            {KINDS.filter((k) => k.key === "all" || counts.get(k.key)).map((k) => (
              <Link key={k.key} href={k.key === "all" ? `/tracker/${p.id}` : `/tracker/${p.id}?show=${k.key}`} className={clsx("rounded-full px-3 py-1 text-xs font-medium", show === k.key ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
                {k.label}{k.key !== "all" ? ` ${counts.get(k.key)}` : ""}
              </Link>
            ))}
          </div>
          {events.length === 0 ? <div className="p-4"><Empty>Nothing yet.</Empty></div> : (
            <ol className="relative px-4 py-3">
              {events.map((e, i) => (
                <li key={i} className="relative flex gap-3 pb-5 last:pb-0">
                  {i < events.length - 1 ? <span className="absolute left-[5px] top-4 h-full w-px bg-slate-200" /> : null}
                  <span className={clsx("relative mt-1.5 h-3 w-3 shrink-0 rounded-full ring-4 ring-white", DOT[e.kind])} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <div className="font-medium text-slate-900">{e.href ? <Link href={e.href} className="hover:underline">{e.title}</Link> : e.title}</div>
                      <div className="text-xs text-slate-500">{e.kind === "labour" ? fmtDate(e.at) : fmtDateTime(e.at)}</div>
                    </div>
                    {e.who ? <div className="text-xs text-slate-500">{e.who}</div> : null}
                    {e.detail ? <div className="mt-0.5 whitespace-pre-line text-sm text-slate-700">{e.detail}</div> : null}
                    {e.pics?.length ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {e.pics.map((ph, j) => ph.image ? (
                          <a key={j} href={ph.url} target="_blank" rel="noreferrer" title={ph.label}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={ph.url} alt={ph.label} className="h-20 w-20 rounded-md border border-slate-200 object-cover" loading="lazy" />
                          </a>
                        ) : <a key={j} href={ph.url} target="_blank" rel="noreferrer" className="link text-xs">📎 {ph.label}</a>)}
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <div className="space-y-4">
          {d.labour.onSiteNow.length || d.labour.upcoming.length ? (
            <Card title="On site">
              {d.labour.onSiteNow.map((w) => <div key={w.name} className="text-sm"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500" />{w.name} <span className="text-xs text-slate-500">since {fmtDateTime(w.since)}</span></div>)}
              {d.labour.upcoming.length ? <div className="mt-2 text-xs font-medium uppercase text-slate-500">Scheduled</div> : null}
              {d.labour.upcoming.slice(0, 8).map((a, i) => <div key={i} className="text-sm">{fmtDate(a.date)}{a.start ? ` ${a.start}` : ""} · {a.name}</div>)}
            </Card>
          ) : null}
          <Card title="Who worked" bodyClass="p-0">
            {d.labour.workers.length === 0 ? <div className="p-4"><Empty>No hours yet.</Empty></div> : (
              <table className="table">
                <thead><tr><th>Name</th><th className="num">Days</th><th className="num">Hours</th></tr></thead>
                <tbody>{d.labour.workers.map((w) => <tr key={w.name}><td>{w.name}</td><td className="num">{w.days}</td><td className="num">{h(w.hours)}{w.ot ? <span className="text-xs text-slate-500"> ({h(w.ot)} OT)</span> : null}</td></tr>)}</tbody>
              </table>
            )}
            {d.labour.first ? <div className="px-4 py-2 text-xs text-slate-500">{fmtDate(d.labour.first)} – {fmtDate(d.labour.last)} · <Link href={`/timesheets?job=${p.id}`} className="link">Timesheets</Link></div> : null}
          </Card>
          <Card title="Change orders" bodyClass="p-0">
            {d.changes.list.length === 0 ? <div className="p-4"><Empty>None.</Empty></div> : (
              <ul className="divide-y divide-slate-100">{d.changes.list.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                  <Link href={`/jobs/${p.id}/changes`} className="min-w-0 truncate hover:underline"><span className="font-mono text-xs text-slate-500">{c.number}</span> {c.title}</Link>
                  <span className="flex shrink-0 items-center gap-2"><span className="tabular-nums">{money(c.amount)}</span><Badge tone={c.status === "APPROVED" ? "green" : c.status === "REJECTED" ? "red" : "amber"}>{c.status === "APPROVED" ? "Approved" : c.status === "REJECTED" ? "Rejected" : c.status === "SUBMITTED" ? "Sent" : "Draft"}</Badge></span>
                </li>
              ))}</ul>
            )}
          </Card>
          <Card title="Drawings" bodyClass="p-0">
            {d.drawings.length === 0 ? <div className="p-4"><Empty>No drawings uploaded.</Empty></div> : (
              <ul className="divide-y divide-slate-100">{d.drawings.map((x) => (
                <li key={x.id} className="px-4 py-2 text-sm"><a href={x.url} target="_blank" rel="noreferrer" className="link">{x.title}</a><div className="text-xs text-slate-500">{[x.rev, x.category, fmtDate(x.at)].filter(Boolean).join(" · ")}</div></li>
              ))}</ul>
            )}
          </Card>
          {d.photos.length ? (
            <Card title={`Photos (${d.photos.length})`}>
              <div className="grid grid-cols-4 gap-1.5">
                {d.photos.slice(0, 24).map((ph, i) => (
                  <a key={i} href={ph.url} target="_blank" rel="noreferrer" title={`${ph.label} · ${fmtDate(ph.at)}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ph.url} alt={ph.label} className="aspect-square w-full rounded border border-slate-200 object-cover" loading="lazy" />
                  </a>
                ))}
              </div>
              {d.photos.length > 24 ? <Link href={`/jobs/${p.id}/documents`} className="link mt-2 block text-xs">All {d.photos.length} photos</Link> : null}
            </Card>
          ) : null}
          {d.otherDocs.length ? (
            <Card title="Other documents" bodyClass="p-0">
              <ul className="divide-y divide-slate-100">{d.otherDocs.slice(0, 15).map((x) => <li key={x.id} className="px-4 py-2 text-sm"><a href={x.url} target="_blank" rel="noreferrer" className="link">{x.title}</a><div className="text-xs text-slate-500">{x.category} · {fmtDate(x.at)}</div></li>)}</ul>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
