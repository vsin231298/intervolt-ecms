"use client";

import { useState } from "react";
import { ActionForm, Submit } from "@/components/ActionForm";
import { ItemRows, NeededBy } from "@/components/ItemRows";
import { requestMaterialAction } from "@/app/actions/materials";

/**
 * Electrician material form. "Request" goes to office as Pending.
 * "Picked up from office" is logged straight as received, so office can track it per job.
 * Job: typed by the electrician, or fixed when opened from inside a job.
 */
export function MaterialRequestForm({ job, suggestions = [], listId, todayIso, tomorrowIso }: { job?: { id: string; label: string }; suggestions?: string[]; listId: string; todayIso: string; tomorrowIso: string }) {
  const [source, setSource] = useState<"REQUEST" | "PICKUP">("REQUEST");
  const pickup = source === "PICKUP";
  const tab = (v: typeof source, text: string) => (
    <button type="button" onClick={() => setSource(v)} className={`flex-1 rounded-md px-3 py-2 text-sm font-medium ${source === v ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}>{text}</button>
  );
  return (
    <ActionForm action={requestMaterialAction} className="space-y-3">
      <input type="hidden" name="source" value={source} />
      <div className="flex gap-1 rounded-lg bg-slate-100 p-1">{tab("REQUEST", "Request")}{tab("PICKUP", "Picked up from office")}</div>
      {job ? (
        <>
          <input type="hidden" name="projectId" value={job.id} />
          <div className="rounded-md bg-slate-50 px-3 py-2 text-sm">Job: <b>{job.label}</b></div>
        </>
      ) : (
        <label className="block"><span className="label">Job name *</span>
          <input name="jobName" required maxLength={200} placeholder="e.g. Smith reno, 12 King St" className="input mt-1" />
        </label>
      )}
      <ItemRows listId={listId} suggestions={suggestions} />
      {pickup ? null : <div><div className="label mb-1">Needed by</div><NeededBy todayIso={todayIso} tomorrowIso={tomorrowIso} /></div>}
      <input name="notes" placeholder={pickup ? "Note (optional)" : "Note (optional), e.g. need it before 9"} className="input" />
      <label className="block text-sm"><span className="text-slate-600">{pickup ? "Photo of slip or material (optional)" : "Photo (optional)"}</span><input type="file" name="photos" accept="image/*" multiple className="mt-1 block w-full text-sm" /></label>
      <Submit className="btn btn-primary w-full">{pickup ? "Log pickup" : "Send request"}</Submit>
    </ActionForm>
  );
}
