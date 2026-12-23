"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import type { ActionState } from "@/lib/action";
import { themeVars, whiteContrast, type Falling, type Holiday, type Scene } from "@/lib/holidays";
import { previewHolidayAction, resetHolidayAction, saveHolidayAction } from "@/app/actions/holidays";
import { ActionForm, Submit } from "./ActionForm";
import { HolidayBand } from "./HolidayTheme";
import { Field } from "./ui";

const FALLING_LABELS: Record<Falling, string> = { none: "Nothing", snow: "Snow", confetti: "Confetti", leaves: "Autumn leaves" };
const SCENE_LABELS: Record<Scene, string> = {
  christmas: "Snowy pines and snowman", fireworks: "City skyline and fireworks", canada: "Canadian flag", harvest: "Pumpkins and turkey",
  halloween: "Haunted house and bats", lights: "String of lights", none: "No picture",
};
const pad = (n: number, len = 2) => String(n).padStart(len, "0");

/** Edit one holiday with a live sample of how it will look. `fresh` = the "add a day" form. */
export function HolidayEditor({ holiday, dateYear, builtIn, fresh }: { holiday: Holiday; dateYear: number; builtIn?: boolean; fresh?: boolean }) {
  const saved = JSON.stringify(holiday);
  const [h, setH] = useState(holiday);
  const [date, setDate] = useState(`${dateYear}-${pad(holiday.month)}-${pad(holiday.day)}`);
  const [state, save, pending] = useActionState(saveHolidayAction, {} as ActionState);
  // Follow the server after a save or a reset, and clear the "add" form once the day is added.
  useEffect(() => {
    const s: Holiday = JSON.parse(saved);
    setH(s);
    setDate(`${dateYear}-${pad(s.month)}-${pad(s.day)}`);
  }, [saved, dateYear, fresh && state.ok ? state.at : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof Holiday>(k: K, v: Holiday[K]) => setH((x) => ({ ...x, [k]: v }));
  const everyYear = h.year === null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const [y, m, d] = date.split("-").map(Number);
    const fd = new FormData();
    fd.set("holiday", JSON.stringify({ ...h, id: fresh ? "" : h.id, month: m, day: d, year: everyYear ? null : y }));
    startTransition(() => save(fd));
  };
  const warn = whiteContrast(h.main) < 4.5 ? "Main colour" : whiteContrast(h.accent) < 3 ? "Second colour" : null;

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-md border border-slate-200" style={themeVars(h) as React.CSSProperties} aria-hidden="true">
        <HolidayBand holiday={h} id={`lights-${h.id}`} />
        <div className="flex">
          <div className="w-40 shrink-0 space-y-1 bg-brand-900 p-2 text-xs font-medium">
            <div className="rounded bg-accent-500 px-2 py-1.5 text-white">Dashboard</div>
            <div className="px-2 py-1.5 text-slate-300">Jobs</div>
          </div>
          <div className="flex flex-1 items-center justify-center bg-slate-50 p-3"><span className="btn btn-primary btn-sm">Button</span></div>
        </div>
      </div>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><input value={h.name} onChange={(e) => set("name", e.target.value)} required maxLength={60} className="input" /></Field>
          <Field label="Greeting (blank for none)"><input value={h.greeting} onChange={(e) => set("greeting", e.target.value)} maxLength={120} className="input" /></Field>
          {h.rule === "thanksgiving" ? (
            <div><span className="label">Date</span><p className="py-2 text-sm">Second Monday of October</p></div>
          ) : (
            <div>
              <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className="input" /></Field>
              <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={everyYear} onChange={(e) => set("year", e.target.checked ? null : Number(date.slice(0, 4)))} className="h-4 w-4" /> Every year on this date</label>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Start days before"><input type="number" min={0} max={60} value={h.daysBefore} onChange={(e) => set("daysBefore", Number(e.target.value))} className="input" /></Field>
            <Field label="Keep days after"><input type="number" min={0} max={60} value={h.daysAfter} onChange={(e) => set("daysAfter", Number(e.target.value))} className="input" /></Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Main colour"><input type="color" value={h.main} onChange={(e) => set("main", e.target.value)} className="input h-10 p-1" /></Field>
            <Field label="Second colour"><input type="color" value={h.accent} onChange={(e) => set("accent", e.target.value)} className="input h-10 p-1" /></Field>
          </div>
          <Field label="Picture"><select value={h.scene} onChange={(e) => set("scene", e.target.value as Scene)} className="input">{Object.entries(SCENE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Falling"><select value={h.falling} onChange={(e) => set("falling", e.target.value as Falling)} className="input">{Object.entries(FALLING_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        </div>
        {warn ? <p className="text-sm text-amber-700">{warn} is too light to read white text on. Pick a darker one.</p> : null}
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={h.enabled} onChange={(e) => set("enabled", e.target.checked)} className="h-4 w-4" /> Turn on for this day</label>
        </div>
        {state.error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p> : null}
        {state.ok ? <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.message}</p> : null}
        <button type="submit" disabled={pending || warn !== null} className="btn btn-primary">{pending ? "Saving…" : fresh ? "Add day" : "Save"}</button>
      </form>
      {fresh ? null : (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          <ActionForm action={previewHolidayAction} closeDetails={false}><input type="hidden" name="id" value={h.id} /><Submit className="btn btn-secondary btn-sm" pendingText="Opening…">Preview in the app</Submit></ActionForm>
          <ActionForm action={resetHolidayAction} closeDetails={false}><input type="hidden" name="id" value={h.id} /><Submit className="btn btn-secondary btn-sm">{builtIn ? "Back to original" : "Remove"}</Submit></ActionForm>
        </div>
      )}
    </div>
  );
}

export function StopPreview({ name }: { name: string }) {
  return (
    <ActionForm action={previewHolidayAction} className="no-print flex flex-wrap items-center justify-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      <span>Previewing {name}. Only you can see this.</span>
      <Submit className="btn btn-secondary btn-sm" pendingText="Stopping…">Stop preview</Submit>
    </ActionForm>
  );
}
