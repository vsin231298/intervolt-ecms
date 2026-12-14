"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/action";
import { Submit } from "./ActionForm";

type Props = {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  workerId: string;
  name: string;
  phone: string | null;
  roles: { value: string; label: string }[];
  invited?: boolean;
};

/** Create a login for an employee, then show the invite message ready to text, WhatsApp or copy. */
export function InviteForm({ action, workerId, name, phone: phone0, roles, invited }: Props) {
  const [state, formAction] = useActionState(action, {} as ActionState);
  const [phone, setPhone] = useState(phone0 ?? "");
  const [copied, setCopied] = useState(false);

  if (state.ok && state.message) {
    const text = state.message;
    const digits = phone.replace(/[^\d+]/g, "");
    const wa = digits.replace(/^\+/, "").length === 10 ? `1${digits.replace(/^\+/, "")}` : digits.replace(/^\+/, "");
    return (
      <div className="space-y-3">
        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Login created and {name} is now active. Send them this message:</p>
        <textarea readOnly value={text} rows={6} className="input w-full font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <div className="flex flex-wrap gap-2">
          <a className="btn btn-primary btn-sm" href={`sms:${digits}?&body=${encodeURIComponent(text)}`}>Text message</a>
          <a className="btn btn-secondary btn-sm" href={`https://wa.me/${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">WhatsApp</a>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <p className="text-xs text-slate-500">The temporary password is shown only now. If it gets lost, set a new one with Edit in the list above.</p>
      </div>
    );
  }
  if (invited) return <p className="text-sm text-slate-600">{name} already has a login. To send a new password, use Edit on their row in the list above.</p>;
  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="workerId" value={workerId} />
      <label className="text-sm">Email (their login) *<input type="email" name="email" required className="input mt-1" /></label>
      <label className="text-sm">Mobile number<input name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="input mt-1" placeholder="416-555-0101" /></label>
      <label className="text-sm">Role<select name="role" defaultValue="ELECTRICIAN" className="input mt-1">{roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></label>
      <p className="self-end text-xs text-slate-500">A temporary password is made for them. Saving also marks {name} active.</p>
      {state.error ? <p role="alert" className="sm:col-span-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p> : null}
      <div className="sm:col-span-2"><Submit pendingText="Creating…">Create login</Submit></div>
    </form>
  );
}
