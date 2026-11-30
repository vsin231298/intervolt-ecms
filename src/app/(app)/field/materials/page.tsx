import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { fmtDate } from "@/lib/dates";
import { qty } from "@/lib/money";
import { Card, Empty } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { MaterialStatus } from "@/components/MaterialStatus";
import { cancelMaterialAction, receiveMaterialAction } from "@/app/actions/materials";
import { myRequests } from "@/services/materials";
import { MaterialRequestForm } from "@/components/MaterialRequestForm";
import { addDays, isoDate, today } from "@/lib/dates";

export const metadata = { title: "My material" };

export default async function MyMaterial() {
  const user = await requireUser("field.use");
  const rows = await myRequests(user);
  return (
    <div className="mx-auto max-w-lg space-y-4 pb-10">
      <div>
        <Link href="/field" className="link text-sm">← My jobs</Link>
        <h1 className="text-xl font-semibold">Material</h1>
        <p className="text-sm text-slate-500">Pending → Processed → Delivered. Tap Received when it&apos;s on site.</p>
      </div>
      <Card title="Request or log material" id="new">
        <MaterialRequestForm listId="req-items" todayIso={isoDate(today())} tomorrowIso={isoDate(addDays(today(), 1))} />
      </Card>
      {rows.length ? <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-slate-500">My requests</h2> : null}
      {rows.map((r) => (
        <Card key={r.id}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">{r.project?.name ?? r.jobName}</div>
              <div className="text-xs text-slate-500">{r.source === "PICKUP" ? "Picked up" : "Sent"} {fmtDate(r.createdAt)}{r.neededBy ? ` · needed ${r.neededBy.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}` : ""}</div>
            </div>
            {r.source === "PICKUP" ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">Picked up</span> : <MaterialStatus status={r.status} />}
          </div>
          <ul className="mt-2 space-y-0.5 text-sm">{r.lines.map((l) => <li key={l.id}>{qty(l.quantity)} {l.unit} · {l.description}</li>)}</ul>
          {r.notes ? <p className="mt-1 text-xs text-slate-500">Your note: {r.notes}</p> : null}
          {r.officeNote ? <p className="mt-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900">Office: {r.officeNote}</p> : null}
          {["REQUESTED", "ORDERED", "PROCESSED", "DELIVERED"].includes(r.status) ? (
            <details className="mt-3" open={r.status === "DELIVERED"}>
              <summary className={r.status === "DELIVERED" ? "btn btn-primary w-full cursor-pointer list-none" : "cursor-pointer list-none text-right text-sm text-slate-500 underline"}>{r.status === "DELIVERED" ? "Received" : "Already got it? Mark received"}</summary>
              <ActionForm action={receiveMaterialAction} className="mt-2 space-y-2">
                <input type="hidden" name="id" value={r.id} />
                <label className="block text-sm"><span className="text-slate-600">Photo of packing slip</span><input type="file" name="slips" accept="image/*" capture="environment" multiple className="mt-1 block w-full text-sm" /></label>
                <input name="note" placeholder="Anything short or damaged? (optional)" className="input" />
                <Submit className="btn btn-primary w-full">Confirm received</Submit>
              </ActionForm>
            </details>
          ) : null}
          {r.status === "RECEIVED" && r.source !== "PICKUP" ? <p className="mt-2 text-xs text-slate-500">Received {fmtDate(r.receivedAt)}{r.slips.length ? ` · ${r.slips.length} packing slip photo${r.slips.length > 1 ? "s" : ""}` : ""}</p> : null}
          {r.status === "REQUESTED" ? (
            <ActionForm action={cancelMaterialAction} className="mt-2 text-right"><input type="hidden" name="id" value={r.id} /><Submit className="btn btn-ghost btn-sm">Cancel request</Submit></ActionForm>
          ) : null}
        </Card>
      ))}
    </div>
  );
}
