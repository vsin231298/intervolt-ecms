"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { ActionState } from "@/lib/action";
import { Submit } from "./ActionForm";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;
type Sent = { text: string; phone: string | null; email: { sent: boolean; error?: string } };

/** After a link is made: say whether the email went, and offer text / WhatsApp / email / copy from the office's own phone. */
function SendLink({ result, to, name, lead }: { result: Sent; to: string; name: string; lead: string }) {
  const [copied, setCopied] = useState(false);
  const { text } = result;
  const digits = (result.phone ?? "").replace(/[^\d+]/g, "");
  const bare = digits.replace(/^\+/, "");
  const wa = bare.length === 10 ? `1${bare}` : bare;
  return (
    <div className="space-y-3">
      <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
        {lead} {result.email.sent ? <>The invite was emailed to <b>{to}</b>. Text it to {name} as well:</> : result.email.error === "Email is not set up" ? <>Email isn&apos;t set up in this app yet, so send it yourself:</> : <>The email couldn&apos;t be sent (the reason is in the app log), so send it yourself:</>}
      </p>
      <textarea readOnly value={text} rows={5} className="input w-full text-xs" onFocus={(e) => e.currentTarget.select()} />
      <div className="flex flex-wrap gap-2">
        <a className="btn btn-primary btn-sm" href={`sms:${digits}?&body=${encodeURIComponent(text)}`}>Text message</a>
        <a className="btn btn-secondary btn-sm" href={`https://wa.me/${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">WhatsApp</a>
        {result.email.sent ? null : <a className="btn btn-secondary btn-sm" href={`mailto:${to}?subject=${encodeURIComponent("Your Intervolt app invite")}&body=${encodeURIComponent(text)}`}>Email</a>}
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
      </div>
      <p className="text-xs text-slate-500">They open the link, create their own password and are signed in. The link works once and expires in 7 days.</p>
    </div>
  );
}

const parse = (s: ActionState): Sent | null => {
  if (!s.ok || !s.message) return null;
  try { return JSON.parse(s.message) as Sent; } catch { return null; }
};

/** Invite an employee who has no login: they get a link to create their own password. */
export function InviteForm({ action, workerId, name, phone: phone0, roles, invited }: { action: Action; workerId: string; name: string; phone: string | null; roles: { value: string; label: string }[]; invited?: boolean }) {
  const [state, formAction] = useActionState(action, {} as ActionState);
  const [phone, setPhone] = useState(phone0 ?? "");
  const [email, setEmail] = useState("");
  const result = parse(state);
  if (result) return <SendLink result={result} to={email} name={name} lead={`${name} is now active.`} />;
  if (invited) return <p className="text-sm text-slate-600">{name} already has a login. To send a new link, use Edit on their row in the list above.</p>;
  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="workerId" value={workerId} />
      <label className="text-sm">Email (their login) *<input type="email" name="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input mt-1" /></label>
      <label className="text-sm">Mobile number<input name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="input mt-1" placeholder="416-555-0101" /></label>
      <label className="text-sm">Role<select name="role" defaultValue="ELECTRICIAN" className="input mt-1">{roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></label>
      <p className="self-end text-xs text-slate-500">They get a link to create their own password. Saving also marks {name} active.</p>
      {state.error ? <p role="alert" className="sm:col-span-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p> : null}
      <div className="sm:col-span-2"><Submit pendingText="Sending…">Send invite</Submit></div>
    </form>
  );
}

/** For an existing login: a fresh link to set their password (lost invite, forgotten password). */
export function PasswordLinkForm({ action, userId, name, email }: { action: Action; userId: string; name: string; email: string }) {
  const [state, formAction] = useActionState(action, {} as ActionState);
  const result = parse(state);
  if (result) return <SendLink result={result} to={email} name={name} lead="New link made." />;
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-slate-50 p-3">
      <input type="hidden" name="userId" value={userId} />
      <p className="flex-1 text-xs text-slate-600">Forgot their password or lost the invite? Send a new link so they can create a password themselves.</p>
      <Submit className="btn btn-secondary btn-sm" pendingText="Sending…">Send set-password link</Submit>
      {state.error ? <p role="alert" className="w-full text-sm text-red-700">{state.error}</p> : null}
    </form>
  );
}

/** Add a login (e.g. office staff) without choosing a password for them: they get a link to create their own. */
export function NewUserForm(props: { action: Action; roles: { value: string; label: string }[] }) {
  // A fresh form (and fresh result) each round, so several people can be added in a row.
  // Closing the Add user drawer resets it, so the next "Add user" click is a blank form.
  const [round, setRound] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = ref.current?.closest("details");
    if (!d) return;
    const onToggle = () => { if (!d.open) setRound((r) => r + 1); };
    d.addEventListener("toggle", onToggle);
    return () => d.removeEventListener("toggle", onToggle);
  }, []);
  return <div ref={ref}><NewUserRound key={round} {...props} /></div>;
}

function NewUserRound({ action, roles }: { action: Action; roles: { value: string; label: string }[] }) {
  const [state, formAction] = useActionState(action, {} as ActionState);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const result = parse(state);
  if (result) return <SendLink result={result} to={email} name={name.split(" ")[0] || "them"} lead="User created." />;
  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Name *<input name="name" required value={name} onChange={(e) => setName(e.target.value)} className="input mt-1" /></label>
      <label className="text-sm">Email (login) *<input type="email" name="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input mt-1" /></label>
      <label className="text-sm">Role *<select name="role" defaultValue="ELECTRICIAN" className="input mt-1">{roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></label>
      <label className="text-sm">Mobile number<input name="phone" className="input mt-1" placeholder="416-555-0101" /></label>
      <p className="sm:col-span-2 text-xs text-slate-500">They get a link to create their own password. For field staff, use Invite in &quot;Employees without a login&quot; below so the login is linked to their employee profile.</p>
      {state.error ? <p role="alert" className="sm:col-span-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p> : null}
      <div className="sm:col-span-2"><Submit pendingText="Creating…">Create user and send link</Submit></div>
    </form>
  );
}
