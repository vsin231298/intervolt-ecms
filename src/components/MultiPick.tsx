"use client";

import { useEffect, useRef } from "react";

/** Pick several options from a dropdown of checkboxes. Submits one value per ticked box (name=a&name=b). Closes on an outside click. */
export function MultiPick({ name, items, selected, all }: { name: string; items: { value: string; label: string }[]; selected: string[]; all: string }) {
  const picked = items.filter((i) => selected.includes(i.value));
  const summary = picked.length === 0 ? all : picked.length === 1 ? picked[0].label : `${picked.length} selected`;
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <details ref={ref} className="group relative w-60">
      <summary className="input flex cursor-pointer list-none items-center justify-between gap-2"><span className="truncate">{summary}</span><span className="text-slate-400">▾</span></summary>
      <div className="absolute z-30 mt-1 max-h-72 w-80 overflow-auto rounded-md border border-slate-200 bg-white p-2 shadow-lg">
        {items.map((i) => (
          <label key={i.value} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-50">
            <input type="checkbox" name={name} value={i.value} defaultChecked={selected.includes(i.value)} /> <span className="truncate">{i.label}</span>
          </label>
        ))}
        <p className="mt-1 border-t border-slate-100 px-2 pt-1 text-xs text-slate-500">Tick as many as you like, then Apply. None ticked = all.</p>
      </div>
    </details>
  );
}
