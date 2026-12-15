"use client";

import { useMemo, useState } from "react";

type Job = { id: string; number: string; name: string; to: string };
type Row = { description: string; qty: string; unit: string; unitPrice: string; amount: string };
export type LetterInitial = { title?: string; number?: string; to?: string; date?: string; jobId?: string; projectNo?: string; project?: string; subject?: string; body?: string; notes?: string; lines?: Row[]; hst?: boolean; signature?: boolean };

const TITLES = ["Change Order", "Estimate", "Quotation", "Letter"];
const blank = (): Row => ({ description: "", qty: "", unit: "", unitPrice: "", amount: "" });
const num = (s: string) => {
  const n = Number(s.replace(/[$,\s]/g, ""));
  return s.trim() && Number.isFinite(n) ? n : null;
};
const rowAmount = (r: Row) => {
  const q = num(r.qty);
  const p = num(r.unitPrice);
  return q != null && p != null ? Math.round(q * p * 100) / 100 : num(r.amount) ?? 0;
};
const money = (n: number) => n.toLocaleString("en-CA", { style: "currency", currency: "CAD" });

export function LetterheadForm({ jobs, initial }: { jobs: Job[]; initial: LetterInitial }) {
  const [title, setTitle] = useState(initial.title && TITLES.includes(initial.title) ? initial.title : initial.title ? "Other" : "Change Order");
  const [jobId, setJobId] = useState(initial.jobId ?? "");
  const [to, setTo] = useState(initial.to ?? "");
  const [projectNo, setProjectNo] = useState(initial.projectNo ?? "");
  const [project, setProject] = useState(initial.project ?? "");
  const [rows, setRows] = useState<Row[]>(initial.lines?.length ? initial.lines : [blank(), blank(), blank()]);
  const [hst, setHst] = useState(initial.hst ?? false);
  const subtotal = useMemo(() => rows.reduce((a, r) => a + rowAmount(r), 0), [rows]);

  const pickJob = (id: string) => {
    setJobId(id);
    const j = jobs.find((x) => x.id === id);
    if (!j) return;
    setProjectNo(j.number);
    setProject(j.name);
    if (j.to) setTo(j.to);
  };
  const setRow = (i: number, k: keyof Row, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  return (
    <form method="post" action="/api/templates/letterhead" target="_blank" className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-4">
        <label className="block">
          <span className="label">Title on the page</span>
          <select name="title" className="input" value={title} onChange={(e) => setTitle(e.target.value)}>
            {TITLES.map((t) => <option key={t}>{t}</option>)}
            <option>Other</option>
          </select>
        </label>
        {title === "Other" ? (
          <label className="block"><span className="label">Custom title</span><input name="customTitle" className="input" defaultValue={initial.title ?? ""} required /></label>
        ) : null}
        <label className="block"><span className="label">Number (optional)</span><input name="number" className="input" placeholder="e.g. CO-07" defaultValue={initial.number ?? ""} /></label>
        <label className="block"><span className="label">Date</span><input type="date" name="date" className="input" defaultValue={initial.date ?? new Date().toLocaleDateString("en-CA")} /></label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">Job (fills in the project and client)</span>
          <select className="input" value={jobId} onChange={(e) => pickJob(e.target.value)}>
            <option value="">Pick a job, or type below</option>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.number} · {j.name}</option>)}
          </select>
        </label>
        <div />
        <label className="block"><span className="label">To</span><textarea name="to" rows={3} className="input" value={to} onChange={(e) => setTo(e.target.value)} placeholder={"Client name\nAddress\nAttn:"} /></label>
        <div className="space-y-4">
          <label className="block"><span className="label">Project No</span><input name="projectNo" className="input" value={projectNo} onChange={(e) => setProjectNo(e.target.value)} /></label>
          <label className="block"><span className="label">Project</span><input name="project" className="input" value={project} onChange={(e) => setProject(e.target.value)} /></label>
        </div>
      </div>

      <label className="block"><span className="label">Subject (optional, shown as "Re:")</span><input name="subject" className="input" defaultValue={initial.subject ?? ""} placeholder="e.g. Add 4 receptacles in Room 204" /></label>
      <label className="block"><span className="label">Description / scope</span><textarea name="body" rows={6} className="input" defaultValue={initial.body ?? ""} placeholder="What the change is, what's included…" /></label>

      <div>
        <span className="label">Pricing lines (leave empty for no table). Fill Qty and Unit price, or just Amount.</span>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th className="w-1/2">Description</th><th>Qty</th><th>Unit</th><th>Unit price</th><th className="num">Amount</th><th></th></tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const auto = num(r.qty) != null && num(r.unitPrice) != null;
                return (
                  <tr key={i}>
                    <td><input className="input" value={r.description} onChange={(e) => setRow(i, "description", e.target.value)} aria-label="Description" /></td>
                    <td><input className="input w-20" inputMode="decimal" value={r.qty} onChange={(e) => setRow(i, "qty", e.target.value)} aria-label="Qty" /></td>
                    <td><input className="input w-16" value={r.unit} onChange={(e) => setRow(i, "unit", e.target.value)} aria-label="Unit" placeholder="ea" /></td>
                    <td><input className="input w-28" inputMode="decimal" value={r.unitPrice} onChange={(e) => setRow(i, "unitPrice", e.target.value)} aria-label="Unit price" /></td>
                    <td className="num">{auto ? money(rowAmount(r)) : <input className="input w-28 text-right" inputMode="decimal" value={r.amount} onChange={(e) => setRow(i, "amount", e.target.value)} aria-label="Amount" />}</td>
                    <td><button type="button" className="btn btn-ghost btn-sm text-red-600" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blank()]))}>Remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRows((rs) => [...rs, blank()])}>+ Add line</button>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="hst" checked={hst} onChange={(e) => setHst(e.target.checked)} /> Add HST</label>
          <input type="hidden" name="hstPercent" value="13" />
          <span className="ml-auto text-sm">
            {hst ? <>Subtotal {money(subtotal)} · HST {money(subtotal * 0.13)} · <b>Total {money(subtotal * 1.13)}</b></> : <b>Total {money(subtotal)} (plus HST)</b>}
          </span>
        </div>
        <input type="hidden" name="lines" value={JSON.stringify(rows)} />
      </div>

      <label className="block"><span className="label">Notes / exclusions (optional)</span><textarea name="notes" rows={3} className="input" defaultValue={initial.notes ?? ""} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="signature" defaultChecked={initial.signature ?? true} /> Add a client sign-off line (Accepted by, Date, PO #)</label>

      <button className="btn btn-primary">Make PDF</button>
      <p className="text-xs text-slate-500">The PDF opens in a new tab, ready to save, print or email. Nothing is saved in the app.</p>
    </form>
  );
}
