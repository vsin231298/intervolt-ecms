"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";

/** Item / qty / unit rows for material forms. Field names: itemName, itemQty, itemUnit. */
export function ItemRows({ suggestions = [], listId, start = 3 }: { suggestions?: string[]; listId: string; start?: number }) {
  const [rows, setRows] = useState(Array.from({ length: start }, (_, i) => i));
  const [next, setNext] = useState(start);
  return (
    <div className="space-y-2">
      {suggestions.length ? <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist> : null}
      <div className="grid grid-cols-[1fr_4.5rem_4rem_1.75rem] gap-2 text-xs font-medium text-slate-500"><span>Item</span><span>Qty</span><span>Unit</span><span /></div>
      {rows.map((k) => (
        <div key={k} className="grid grid-cols-[1fr_4.5rem_4rem_1.75rem] items-center gap-2">
          <input name="itemName" placeholder="e.g. 14/2 NMD90" list={suggestions.length ? listId : undefined} className="input" aria-label="Item" />
          <input name="itemQty" inputMode="decimal" placeholder="0" className="input" aria-label="Quantity" />
          <input name="itemUnit" placeholder="ea" list={`${listId}-units`} className="input" aria-label="Unit" />
          {rows.length > 1 ? <button type="button" aria-label="Remove row" onClick={() => setRows(rows.filter((r) => r !== k))} className="text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button> : <span />}
        </div>
      ))}
      <datalist id={`${listId}-units`}>{["ea", "box", "m", "ft", "roll", "pkg", "spool", "length"].map((u) => <option key={u} value={u} />)}</datalist>
      <button type="button" onClick={() => { setRows([...rows, next]); setNext(next + 1); }} className="btn btn-ghost btn-sm"><Plus className="h-4 w-4" /> Add item</button>
    </div>
  );
}

/** Needed by: Today / Tomorrow / pick a date. Posts `neededBy` (YYYY-MM-DD). */
export function NeededBy({ todayIso, tomorrowIso }: { todayIso: string; tomorrowIso: string }) {
  const [mode, setMode] = useState<"today" | "tomorrow" | "date">("tomorrow");
  const [date, setDate] = useState(tomorrowIso);
  const value = mode === "today" ? todayIso : mode === "tomorrow" ? tomorrowIso : date;
  const btn = (m: typeof mode, label: string) => (
    <button type="button" onClick={() => setMode(m)} className={"rounded-md py-2 text-sm font-medium " + (mode === m ? "bg-brand-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200")}>{label}</button>
  );
  return (
    <div className="space-y-2">
      <input type="hidden" name="neededBy" value={value} />
      <div className="grid grid-cols-3 gap-1">{btn("today", "Today")}{btn("tomorrow", "Tomorrow")}{btn("date", "Pick date")}</div>
      {mode === "date" ? <input type="date" min={todayIso} value={date} onChange={(e) => setDate(e.target.value)} className="input" aria-label="Needed by date" /> : null}
    </div>
  );
}
