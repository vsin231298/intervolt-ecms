import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { addDays, fmtDate, fmtDateTime, isoDate, parseDate, today } from "@/lib/dates";
import { qty } from "@/lib/money";
import { Card, Empty, PageHeader, Tabs } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { MaterialStatus } from "@/components/MaterialStatus";
import { cancelMaterialAction, requestMaterialAction, setMaterialStatusAction, tagMaterialJobAction } from "@/app/actions/materials";
import { ItemRows } from "@/components/ItemRows";
import { OFFICE_TABS, isMaterialOffice, officeCounts, officeRequests, usageReport, type OfficeTab } from "@/services/materials";

export const metadata = { title: "Material" };

const day = (d: Date) => d.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const thumbs = (urls: string[], label: string) => urls.length ? (
  <span className="flex flex-wrap gap-1">{urls.map((v, i) => <a key={v} href={`${v}?inline=1`} target="_blank" rel="noreferrer" className="link text-xs">{label}{urls.length > 1 ? ` ${i + 1}` : ""} 📷</a>)}</span>
) : null;

const woLabel = (j: { number: string; name: string; location: string | null; siteContactName: string | null; client: { name: string } | null }) =>
  [j.number, j.client?.name ?? j.siteContactName ?? j.name, j.location].filter(Boolean).join(" · ");

export default async function MaterialsPage({ searchParams }: { searchParams: Promise<{ tab?: string; job?: string; from?: string; to?: string }> }) {
  const user = await requireUser();
  if (!isMaterialOffice(user)) redirect("/field/materials");
  const sp = await searchParams;
  const tab: OfficeTab = (OFFICE_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as OfficeTab) : "pending";
  const monday = addDays(today(), -((today().getUTCDay() + 6) % 7));
  const from = parseDate(sp.from) ?? (tab === "used" ? monday : addDays(today(), -30));
  const to = parseDate(sp.to) ?? today();
  const [counts, jobs] = await Promise.all([
    officeCounts(user),
    prisma.project.findMany({ where: { stage: { in: ["ACTIVATION", "EXECUTION", "CLOSEOUT"] }, mergedIntoId: null }, orderBy: { name: "asc" }, select: { id: true, number: true, name: true, location: true, siteContactName: true, client: { select: { name: true } } } }),
  ]);
  const href = (o: Record<string, string | undefined>) => "/materials?" + new URLSearchParams(Object.entries({ tab, job: sp.job, ...o }).filter(([, v]) => v) as [string, string][]).toString();
  const rows = tab === "used" ? [] : await officeRequests(user, tab, { from, to, projectId: sp.job && sp.job !== "none" ? sp.job : undefined, untagged: sp.job === "none" });
  const used = tab === "used" ? await usageReport(user, from, to, sp.job && sp.job !== "none" ? sp.job : undefined) : null;

  return (
    <div className="space-y-4">
      <PageHeader title="Material" subtitle="Electrician requests and pickups, deliveries at the office, and material used each day. Tag each one to a job (WO #)." />
      <Tabs current={tab} items={[
        { key: "pending", label: "Pending", href: href({ tab: "pending" }), count: counts.pending },
        { key: "processed", label: "Processed", href: href({ tab: "processed" }), count: counts.processed },
        { key: "delivered", label: "Delivered", href: href({ tab: "delivered" }), count: counts.delivered },
        { key: "received", label: "Received / picked up", href: href({ tab: "received" }) },
        { key: "arrivals", label: "Office deliveries", href: href({ tab: "arrivals" }), count: counts.arrivals },
        { key: "used", label: "Material used", href: href({ tab: "used", from: undefined, to: undefined }) },
      ]} />
      <form className="card flex flex-wrap items-end gap-3 p-3">
        <input type="hidden" name="tab" value={tab} />
        <label className="text-sm">Job<select name="job" defaultValue={sp.job ?? ""} className="input mt-1 w-72"><option value="">All jobs</option>{tab !== "used" ? <option value="none">Not tagged yet</option> : null}{jobs.map((j) => <option key={j.id} value={j.id}>{woLabel(j)}</option>)}</select></label>
        {tab === "used" || tab === "received" || tab === "arrivals" ? <>
          <label className="text-sm">From<input type="date" name="from" defaultValue={isoDate(from)} className="input mt-1" /></label>
          <label className="text-sm">To<input type="date" name="to" defaultValue={isoDate(to)} className="input mt-1" /></label>
        </> : null}
        <button className="btn btn-secondary">Apply</button>
      </form>

      {tab === "arrivals" ? (
        <Card title="Log a delivery at the office">
          <ActionForm action={requestMaterialAction} className="grid gap-3 md:grid-cols-2">
            <input type="hidden" name="source" value="DELIVERY" />
            <div className="space-y-3">
              <label className="block"><span className="label">Job name *</span><input name="jobName" required maxLength={200} placeholder="As written on the box or slip" className="input mt-1" /></label>
              <label className="block"><span className="label">Tag to job (if you know it)</span>
                <select name="projectId" defaultValue="" className="input mt-1"><option value="">Later</option>{jobs.map((j) => <option key={j.id} value={j.id}>{woLabel(j)}</option>)}</select>
              </label>
              <label className="block text-sm"><span className="label">Picture of delivery / packing slip *</span><input type="file" name="photos" accept="image/*" capture="environment" multiple className="mt-1 block w-full text-sm" /></label>
              <input name="notes" placeholder="Note (optional), e.g. 3 boxes from Nedco" className="input" />
            </div>
            <div className="space-y-3">
              <div className="label">Items (optional)</div>
              <ItemRows listId="arrival-items" start={2} />
              <Submit className="btn btn-primary w-full">Save delivery</Submit>
            </div>
          </ActionForm>
        </Card>
      ) : null}

      {used ? (
        <>
          <Card title={`Totals by job: ${fmtDate(from)} – ${fmtDate(to)}`} bodyClass="overflow-x-auto">
            {used.totals.length === 0 ? <Empty>Nothing sent for these dates.</Empty> : (
              <table className="table"><thead><tr><th>Job</th><th>Item</th><th className="num">Qty</th><th>Unit</th></tr></thead>
                <tbody>{used.totals.map((t, i) => <tr key={i}><td>{t.project}</td><td>{t.description}</td><td className="num font-semibold">{qty(t.qty)}</td><td>{t.unit}</td></tr>)}</tbody></table>
            )}
          </Card>
          <Card title="Day by day" bodyClass="overflow-x-auto">
            {used.rows.length === 0 ? <Empty>Nothing sent.</Empty> : (
              <table className="table"><thead><tr><th>Date</th><th>Job</th><th>Who</th><th>Item</th><th className="num">Qty</th><th>Unit</th><th>Note</th></tr></thead>
                <tbody>{used.rows.map((r) => <tr key={r.id}><td className="whitespace-nowrap">{day(r.usedOn)}</td><td>{r.project.name}</td><td>{r.worker?.name ?? "Office"}</td><td>{r.description}</td><td className="num">{qty(r.quantity)}</td><td>{r.unit}</td><td className="text-xs text-slate-500">{r.note}</td></tr>)}</tbody></table>
            )}
          </Card>
        </>
      ) : (
        <Card bodyClass="overflow-x-auto">
          {rows.length === 0 ? <Empty>{tab === "pending" ? "No new requests." : tab === "arrivals" ? "No deliveries logged for these dates." : "Nothing here."}</Empty> : (
            <table className="table">
              <thead><tr><th>{tab === "arrivals" ? "Logged" : "Requested"}</th><th>Who</th><th>Job</th><th>Items</th><th>Needed by</th><th>Status</th><th className="w-80"></th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const late = r.neededBy && r.neededBy < today() && ["REQUESTED", "PROCESSED", "ORDERED"].includes(r.status);
                  return (
                    <tr key={r.id} className="align-top">
                      <td className="whitespace-nowrap text-xs">{fmtDateTime(r.createdAt)}</td>
                      <td>{r.requestedBy}</td>
                      <td className="min-w-56">
                        {r.jobName ? <div className="text-sm">&ldquo;{r.jobName}&rdquo;</div> : null}
                        {r.project ? <Link href={`/jobs/${r.project.id}`} className="link text-xs font-mono">{r.project.number}</Link> : <div className="text-xs font-medium text-amber-700">Not tagged</div>}
                        <details className="mt-1" open={!r.project}>
                          <summary className="cursor-pointer list-none text-xs text-slate-500 underline">{r.project ? "Change job" : "Tag to job"}</summary>
                          <ActionForm action={tagMaterialJobAction} className="mt-1 flex gap-1.5">
                            <input type="hidden" name="id" value={r.id} />
                            <select name="projectId" defaultValue={r.projectId ?? ""} className="input min-w-0 flex-1 py-1 text-xs" aria-label="Job"><option value="">Pick WO #…</option>{jobs.map((j) => <option key={j.id} value={j.id}>{woLabel(j)}</option>)}</select>
                            <Submit className="btn btn-secondary btn-sm" pendingText="…">Save</Submit>
                          </ActionForm>
                        </details>
                      </td>
                      <td>
                        <ul className="space-y-0.5 text-sm">{r.lines.map((l) => <li key={l.id}><b>{qty(l.quantity)} {l.unit}</b> {l.description}</li>)}</ul>
                        {r.notes ? <div className="mt-1 text-xs text-slate-600">Note: {r.notes}</div> : null}
                        {thumbs(r.photos, "Photo")}
                      </td>
                      <td className={"whitespace-nowrap " + (late ? "font-semibold text-red-700" : "")}>{r.neededBy ? day(r.neededBy) : "—"}</td>
                      <td>
                        {r.source !== "REQUEST" ? <span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{r.source === "DELIVERY" ? "Delivered to office" : "Picked up from office"}</span> : <MaterialStatus status={r.status} />}
                        <div className="mt-1 space-y-0.5 text-[11px] text-slate-500">
                          {r.processedAt ? <div>Processed {fmtDateTime(r.processedAt)} · {r.who(r.processedById)}</div> : null}
                          {r.deliveredAt ? <div>Delivered {fmtDateTime(r.deliveredAt)} · {r.who(r.deliveredById)}</div> : null}
                          {r.receivedAt && r.source === "REQUEST" ? <div>Received {fmtDateTime(r.receivedAt)} · {r.who(r.receivedById)}</div> : null}
                        </div>
                      </td>
                      <td>
                        {r.officeNote ? <div className="mb-1 text-xs text-blue-800">Note to electrician: {r.officeNote}</div> : null}
                        {["REQUESTED", "ORDERED", "PROCESSED"].includes(r.status) ? (
                          <div className="space-y-1.5">
                            {(r.status === "REQUESTED" ? ["PROCESSED", "DELIVERED"] : ["DELIVERED"]).map((st) => (
                              <ActionForm key={st} action={setMaterialStatusAction} className="flex gap-1.5">
                                <input type="hidden" name="id" value={r.id} />
                                <input type="hidden" name="status" value={st} />
                                <input name="note" placeholder="Note for the electrician (optional)" className="input min-w-0 flex-1 py-1 text-sm" />
                                <Submit className={"btn btn-sm whitespace-nowrap " + (st === "PROCESSED" || r.status !== "REQUESTED" ? "btn-secondary" : "btn-ghost")} pendingText="…">{st === "PROCESSED" ? "Mark processed" : "Mark delivered"}</Submit>
                              </ActionForm>
                            ))}
                          </div>
                        ) : null}
                        {r.status === "DELIVERED" ? <div className="text-xs text-slate-500">Waiting for {r.requestedBy.split(" ")[0]} to confirm received.</div> : null}
                        {r.status === "RECEIVED" ? <div className="space-y-1">{thumbs(r.slips, r.source === "REQUEST" ? "Packing slip" : "Photo") ?? (r.source !== "REQUEST" ? null : <span className="text-xs text-amber-700">No packing slip photo</span>)}{r.receivedNote ? <div className="text-xs text-amber-800">Note: {r.receivedNote}</div> : null}</div> : null}
                        {!["RECEIVED", "CANCELLED"].includes(r.status) ? (
                          <ActionForm action={cancelMaterialAction} className="mt-1"><input type="hidden" name="id" value={r.id} /><Submit className="btn btn-ghost btn-sm text-slate-500" pendingText="…">Cancel</Submit></ActionForm>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </div>
  );
}
