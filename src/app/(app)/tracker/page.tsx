import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { fmtDate } from "@/lib/dates";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { LiveSearch } from "@/components/LiveSearch";
import { searchJobs } from "@/services/tracker";

export const metadata = { title: "Job Tracker" };

export default async function TrackerPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser("jobs.view");
  const q = ((await searchParams).q ?? "").slice(0, 100);
  const rows = await searchJobs(user, q);
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title="Job Tracker" subtitle="Search a job, open it, and see everything: material, labour, work orders, change orders, billing, drawings and photos." />
      <LiveSearch initial={q} placeholder="Job name, WO #, client or address…" />
      <Card title={q ? `${rows.length} job${rows.length === 1 ? "" : "s"} found` : "Recent jobs"} bodyClass="p-0">
        {rows.length === 0 ? <div className="p-4"><Empty>No jobs match “{q}”.</Empty></div> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/tracker/${r.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-slate-50">
                  <span className="w-32 shrink-0 font-mono text-sm text-slate-600">{r.pendingReview ? "—" : r.number}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-900">{r.client?.name ?? r.siteContactName ?? r.name}</span>
                    <span className="block truncate text-xs text-slate-500">{[r.location, r.client?.name && r.name !== r.client.name ? r.name : null].filter(Boolean).join(" · ") || "No address"}</span>
                  </span>
                  <span className="hidden text-xs text-slate-500 md:block">{r._count.materialRequests} material · {r._count.timeEntries} time entries · {r._count.changeOrders} CO</span>
                  <span className="hidden w-24 text-right text-xs text-slate-400 sm:block">{fmtDate(r.updatedAt)}</span>
                  <Badge tone={r.status.tone}>{r.status.label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
