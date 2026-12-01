"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Search, Trash2, X } from "lucide-react";
import { dispatchAdd, dispatchMove, dispatchPublish, dispatchRemove, type DispatchResult } from "@/app/actions/dispatch";

export type DJob = { id: string; label: string; number: string; review: boolean; type: string };
export type DShift = { id: string; workerId: string; projectId: string; date: string; start: string | null; end: string | null; hours: number; published: boolean; label: string };
export type DWorker = { id: string; name: string; trade: string };
export type DOff = { workerId: string; from: string; to: string; pending: boolean; partial: string | null };

type Drag = { kind: "job"; id: string } | { kind: "shift"; id: string } | null;

function t12(t: string | null) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`;
}
const dayLabel = (iso: string) => {
  const d = new Date(iso + "T00:00:00Z");
  return { dow: d.toLocaleDateString("en-CA", { weekday: "short", timeZone: "UTC" }), md: d.toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" }) };
};

/**
 * Drag and drop dispatch board. Rows = employees, columns = days.
 * Drag a job from the left onto a person/day to add a draft shift. Drag a shift to move it, or onto the bin to remove.
 * On a phone/tablet: tap a job or shift, then tap the box where it should go.
 */
export function DispatchBoard({ days, weekEndIso, workers, jobs, shifts: initial, offs, todayIso, defaults }: {
  days: string[]; weekEndIso: string; workers: DWorker[]; jobs: DJob[]; shifts: DShift[]; offs: DOff[]; todayIso: string; defaults: { start: string; end: string; breakMin: number };
}) {
  const [shifts, setShifts] = useState(initial);
  const [drag, setDrag] = useState<Drag>(null);
  const [picked, setPicked] = useState<Drag>(null);
  const [over, setOver] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const [start, setStart] = useState(defaults.start);
  const [end, setEnd] = useState(defaults.end);
  const [brk, setBrk] = useState(defaults.breakMin);
  // Remember the last times used on this computer.
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem("dispatch.times") ?? "null"); if (v) { setStart(v.start ?? defaults.start); setEnd(v.end ?? defaults.end); setBrk(v.brk ?? defaults.breakMin); } } catch {} }, [defaults]);
  useEffect(() => { try { localStorage.setItem("dispatch.times", JSON.stringify({ start, end, brk })); } catch {} }, [start, end, brk]);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);
  const [, startT] = useTransition();
  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const scheduled = useMemo(() => new Set(shifts.map((s) => s.projectId)), [shifts]);
  const drafts = shifts.filter((s) => !s.published).length;
  const shown = jobs.filter((j) => (!onlyFree || !scheduled.has(j.id)) && (!q || `${j.label} ${j.number}`.toLowerCase().includes(q.toLowerCase())));

  const report = (r: DispatchResult, okText: string) => {
    if (!r.ok) setMsg({ tone: "err", text: r.error ?? "Could not save." });
    else if (r.warnings?.length) setMsg({ tone: "warn", text: r.warnings.join(" ") });
    else setMsg({ tone: "ok", text: okText });
  };

  const offFor = (workerId: string, iso: string) => offs.find((o) => o.workerId === workerId && o.from <= iso && o.to >= iso);

  function place(d: NonNullable<Drag>, workerId: string, iso: string) {
    setMsg(null);
    if (d.kind === "job") {
      const job = jobById.get(d.id);
      if (!job) return;
      if (shifts.some((s) => s.projectId === d.id && s.workerId === workerId && s.date === iso)) { setMsg({ tone: "warn", text: "Already on that job that day." }); return; }
      const tmp: DShift = { id: "tmp-" + Math.random(), workerId, projectId: d.id, date: iso, start: start || null, end: end || null, hours: 0, published: false, label: job.label };
      setShifts((s) => [...s, tmp]);
      startT(async () => {
        const r = await dispatchAdd(d.id, workerId, iso, start, end, start && end ? brk : 0);
        if (r.ok && r.id) setShifts((s) => s.map((x) => (x.id === tmp.id ? { ...x, id: r.id! } : x)));
        else if (!r.ok) setShifts((s) => s.filter((x) => x.id !== tmp.id));
        report(r, `Added ${job.label.split(" · ")[0]} (draft).`);
      });
    } else {
      const sh = shifts.find((s) => s.id === d.id);
      if (!sh || (sh.workerId === workerId && sh.date === iso)) return;
      if (sh.id.startsWith("tmp-")) return;
      const before = sh;
      setShifts((s) => s.map((x) => (x.id === sh.id ? { ...x, workerId, date: iso } : x)));
      startT(async () => {
        const r = await dispatchMove(sh.id, workerId, iso);
        if (!r.ok) setShifts((s) => s.map((x) => (x.id === sh.id ? before : x)));
        report(r, sh.published ? "Moved. The electrician was notified." : "Moved.");
      });
    }
  }

  function remove(id: string) {
    const sh = shifts.find((s) => s.id === id);
    if (!sh || id.startsWith("tmp-")) return;
    if (sh.published && !window.confirm("This shift is published. Remove it? The electrician will be notified.")) return;
    setShifts((s) => s.filter((x) => x.id !== id));
    startT(async () => {
      const r = await dispatchRemove(id);
      if (!r.ok) setShifts((s) => [...s, sh]);
      report(r, "Removed.");
    });
  }

  function publish() {
    startT(async () => {
      const r = await dispatchPublish(days[0], weekEndIso);
      if (r.ok) setShifts((s) => s.map((x) => ({ ...x, published: true })));
      report(r, r.published ? `Published ${r.published} shift${r.published === 1 ? "" : "s"}. Electricians were notified.` : "Nothing to publish.");
    });
  }

  // Some browsers cancel a drag if the page changes the moment it starts, so the highlight is set a tick later.
  const startDrag = (d: NonNullable<Drag>) => (e: React.DragEvent) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", `${d.kind}:${d.id}`); setTimeout(() => setDrag(d), 0); };
  // Read what is being dropped from the drag itself (works even if the highlight state was missed).
  const dropped = (e: React.DragEvent): Drag => { const [kind, id] = (e.dataTransfer.getData("text/plain") || "").split(":"); return (kind === "job" || kind === "shift") && id ? { kind, id } : drag; };
  const endDrag = () => { setDrag(null); setOver(null); };
  const tapPick = (d: NonNullable<Drag>) => (e: React.MouseEvent) => { e.stopPropagation(); setPicked((p) => (p && p.kind === d.kind && p.id === d.id ? null : d)); };
  const active = drag ?? picked;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-sm text-slate-600">New shifts
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="input w-28 py-1" aria-label="Start time" />–
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="input w-28 py-1" aria-label="End time" />
          <span className="ml-1">break</span><input type="number" min={0} max={480} step={5} value={brk} onChange={(e) => setBrk(Number(e.target.value) || 0)} className="input w-16 py-1" aria-label="Break minutes" />min
        </label>
        <div
          onDragOver={(e) => { e.preventDefault(); if (over !== "bin") setOver("bin"); }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => { e.preventDefault(); const d = dropped(e); if (d?.kind === "shift") remove(d.id); endDrag(); }}
          onClick={() => { if (picked?.kind === "shift") { remove(picked.id); setPicked(null); } }}
          className={`flex items-center gap-1.5 rounded-md border border-dashed px-3 py-1.5 text-sm ${over === "bin" ? "border-red-500 bg-red-50 text-red-700" : active?.kind === "shift" ? "border-red-300 text-red-600" : "border-slate-300 text-slate-400"}`}>
          <Trash2 className="h-4 w-4" />Drop here to remove
        </div>
        <div className="ml-auto flex items-center gap-2">
          {drafts ? <span className="text-sm text-amber-700">{drafts} draft{drafts === 1 ? "" : "s"} not published</span> : <span className="text-sm text-slate-500">All published</span>}
          <button type="button" onClick={publish} disabled={!drafts} className="btn btn-primary">Publish week</button>
        </div>
      </div>
      {msg ? (
        <div role="status" className={`flex items-start justify-between gap-2 rounded-md px-3 py-2 text-sm ${msg.tone === "err" ? "bg-red-50 text-red-800" : msg.tone === "warn" ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800"}`}>
          <span>{msg.text}</span><button type="button" onClick={() => setMsg(null)} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
      ) : null}
      {picked ? <div className="rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900">Now tap the box (person + day) where it goes.{picked.kind === "shift" ? " Or tap “Drop here to remove”." : ""} <button type="button" className="link ml-1" onClick={() => setPicked(null)}>Cancel</button></div> : null}

      <div className="flex gap-3">
        {/* Jobs */}
        <aside className="card w-64 shrink-0 p-0">
          <div className="space-y-2 border-b border-slate-100 p-3">
            <div className="text-sm font-semibold">Jobs</div>
            <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search job, WO #, address" className="input py-1.5 text-sm" style={{ paddingLeft: "2rem" }} /></div>
            <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />Only jobs with nobody this week</label>
          </div>
          <ul className="max-h-[70vh] space-y-1.5 overflow-y-auto p-2">
            {shown.length === 0 ? <li className="p-2 text-xs text-slate-500">No jobs.</li> : shown.map((j) => {
              const sel = picked?.kind === "job" && picked.id === j.id;
              return (
                <li key={j.id} draggable onDragStart={startDrag({ kind: "job", id: j.id })} onDragEnd={endDrag} onClick={tapPick({ kind: "job", id: j.id })}
                  className={`cursor-grab select-none rounded-md border px-2.5 py-2 text-xs active:cursor-grabbing ${sel ? "border-blue-500 bg-blue-50 ring-2 ring-blue-200" : "border-slate-200 bg-white hover:border-slate-300"}`}>
                  <div className="font-medium text-slate-900">{j.label.split(" · ")[0]}</div>
                  <div className="truncate text-slate-500">{j.label.split(" · ").slice(1).join(" · ") || "No address"}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                    <span className="font-mono">{j.review ? "No WO # yet" : j.number}</span>
                    {!scheduled.has(j.id) ? <span className="rounded bg-amber-100 px-1 text-amber-800">nobody this week</span> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Board */}
        <div className="card min-w-0 flex-1 overflow-x-auto p-0">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 w-40 border-b border-r border-slate-200 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-600">Employee</th>
                {days.map((iso) => { const l = dayLabel(iso); return (
                  <th key={iso} className={`min-w-[8.5rem] border-b border-slate-200 px-2 py-2 text-left font-semibold ${iso === todayIso ? "bg-orange-50 text-orange-700" : "bg-slate-50 text-slate-600"}`}>{l.dow} <span className="font-normal">{l.md}</span></th>
                ); })}
              </tr>
            </thead>
            <tbody>
              {workers.map((w) => {
                const total = shifts.filter((s) => s.workerId === w.id).length;
                return (
                  <tr key={w.id} className="align-top">
                    <td className="sticky left-0 z-10 border-b border-r border-slate-200 bg-white px-3 py-2">
                      <div className="font-medium text-slate-900">{w.name}</div>
                      <div className="text-[10px] text-slate-500">{w.trade}{total ? ` · ${total} shift${total === 1 ? "" : "s"}` : ""}</div>
                    </td>
                    {days.map((iso) => {
                      const cell = `${w.id}|${iso}`;
                      const here = shifts.filter((s) => s.workerId === w.id && s.date === iso);
                      const off = offFor(w.id, iso);
                      return (
                        <td key={iso}
                          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== cell) setOver(cell); }}
                          onDragLeave={() => setOver((o) => (o === cell ? null : o))}
                          onDrop={(e) => { e.preventDefault(); const d = dropped(e); if (d) place(d, w.id, iso); endDrag(); }}
                          onClick={() => { if (picked) { place(picked, w.id, iso); setPicked(null); } }}
                          className={`h-16 border-b border-slate-100 p-1 transition-colors ${over === cell ? "bg-blue-50 ring-2 ring-inset ring-blue-400" : picked ? "cursor-pointer hover:bg-blue-50" : ""} ${iso === todayIso ? "bg-orange-50/40" : ""}`}>
                          {off ? <div className={`mb-1 rounded px-1.5 py-0.5 text-[10px] ${off.pending ? "bg-purple-50 text-purple-700" : "bg-slate-100 text-slate-600"}`} style={off.pending ? undefined : { backgroundImage: "repeating-linear-gradient(45deg,transparent,transparent 4px,rgba(100,116,139,.12) 4px,rgba(100,116,139,.12) 8px)" }}>{off.pending ? "Time off asked" : "Time off"}{off.partial ? ` ${off.partial}` : ""}</div> : null}
                          <div className="space-y-1">
                            {here.map((s) => {
                              const sel = picked?.kind === "shift" && picked.id === s.id;
                              return (
                                <div key={s.id} draggable={!s.id.startsWith("tmp-")} onDragStart={startDrag({ kind: "shift", id: s.id })} onDragEnd={endDrag} onClick={tapPick({ kind: "shift", id: s.id })}
                                  title={s.published ? "Published" : "Draft (not published yet)"}
                                  className={`group cursor-grab select-none rounded-md px-1.5 py-1 leading-tight active:cursor-grabbing ${s.published ? "border border-brand-600 bg-brand-600 text-white" : "border border-dashed border-brand-600 bg-white text-brand-700"} ${sel ? "ring-2 ring-blue-400 ring-offset-1" : ""} ${s.id.startsWith("tmp-") ? "opacity-60" : ""}`}>
                                  <div className="truncate font-medium">{s.label.split(" · ")[0]}</div>
                                  <div className={`truncate text-[10px] ${s.published ? "text-white/80" : "text-slate-500"}`}>{s.start ? `${t12(s.start)}–${t12(s.end)}` : `${s.hours} h`}{s.label.split(" · ")[1] ? ` · ${s.label.split(" · ")[1]}` : ""}</div>
                                  {!s.id.startsWith("tmp-") ? <Link href={`/schedule?view=board&from=${days[0]}&edit=${s.id}`} onClick={(e) => e.stopPropagation()} className={`hidden text-[10px] underline group-hover:inline ${s.published ? "text-white/90" : "text-brand-700"}`}>Edit</Link> : null}
                                </div>
                              );
                            })}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded border border-dashed border-brand-600 bg-white" />Draft (electrician can&apos;t see it yet)</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-5 rounded bg-brand-600" />Published</span>
        <span>Drag a job onto a person and day. Drag a shift to move it. On a phone or tablet: tap, then tap where it goes.</span>
      </div>
    </div>
  );
}
