"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Camera, FileText, Image as ImageIcon, Plus, Send, X } from "lucide-react";
import type { ActionState } from "@/lib/action";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** Re-checks for new messages every few seconds while nobody is typing. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    document.getElementById("end")?.scrollIntoView({ block: "end" });
    const id = setInterval(() => {
      const typing = (document.activeElement as HTMLTextAreaElement | null)?.value;
      if (!typing && document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}

function SendBtn() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-label="Send" className="btn btn-primary h-11 w-11 shrink-0 p-0"><Send className="h-4 w-4" /></button>;
}

const DOC_TYPES = ".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt,.dwg,.dxf,.zip,image/*";
const MAX_FILES = 10;

export function ChatBox({ action, conversationId }: { action: Action; conversationId: string }) {
  const [state, formAction] = useActionState(action, {} as ActionState);
  const ref = useRef<HTMLFormElement>(null);
  const hidden = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [menu, setMenu] = useState(false);
  const [warn, setWarn] = useState<string | null>(null);
  /** Shown right away while the message is on its way (the real one replaces it). */
  const [sending, setSending] = useState<{ text: string; files: number } | null>(null);
  const sync = (list: File[]) => {
    setFiles(list);
    if (hidden.current) { const dt = new DataTransfer(); list.forEach((f) => dt.items.add(f)); hidden.current.files = dt.files; }
  };
  const add = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    const next = [...files, ...picked];
    setWarn(next.length > MAX_FILES ? `Max ${MAX_FILES} files per message.` : null);
    sync(next.slice(0, MAX_FILES));
    setMenu(false);
  };
  useEffect(() => {
    setSending(null);
    if (state.ok) { ref.current?.reset(); sync([]); setWarn(null); document.getElementById("end")?.scrollIntoView({ block: "end" }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const pick = "flex flex-col items-center gap-1 rounded-lg bg-white px-2 py-3 text-xs font-medium text-slate-700 shadow-sm ring-1 ring-slate-200 active:bg-slate-100";
  return (
    <form ref={ref} action={formAction} className="sticky bottom-0 relative space-y-2 bg-slate-50 py-2"
      onSubmit={(e) => {
        const ta = e.currentTarget.elements.namedItem("body") as HTMLTextAreaElement | null;
        const text = ta?.value.trim() ?? "";
        if (!text && !files.length) return;
        setSending({ text, files: files.length });
        // clear the box right away; the form data is already taken
        setTimeout(() => { if (ta) ta.value = ""; }, 0);
      }}>
      {sending ? (
        <div className="flex justify-end">
          <div className="max-w-[80%] rounded-2xl bg-brand-600/80 px-3 py-2 text-sm text-white">
            {sending.files ? <div className="text-xs opacity-80">📎 {sending.files} file{sending.files > 1 ? "s" : ""}</div> : null}
            {sending.text ? <div className="whitespace-pre-line break-words">{sending.text}</div> : null}
            <div className="mt-0.5 text-right text-[11px] text-white/70">Sending…</div>
          </div>
        </div>
      ) : null}
      <input type="hidden" name="conversationId" value={conversationId} />
      <input ref={hidden} type="file" name="files" multiple hidden />
      {files.length ? (
        <div className="flex flex-wrap gap-2">
          {files.map((f, i) => (
            <span key={i} className="flex max-w-[14rem] items-center gap-1.5 rounded-full bg-white py-1 pl-1 pr-2 text-xs shadow-sm ring-1 ring-slate-200">
              {f.type.startsWith("image/") ? <img src={URL.createObjectURL(f)} alt="" className="h-7 w-7 rounded-full object-cover" /> : <FileText className="ml-1 h-4 w-4 text-slate-500" />}
              <span className="truncate">{f.name}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => sync(files.filter((_, j) => j !== i))} className="text-slate-400 hover:text-slate-700"><X className="h-3.5 w-3.5" /></button>
            </span>
          ))}
        </div>
      ) : null}
      {menu ? (
        <div className="grid grid-cols-3 gap-2">
          <label className={pick}><Camera className="h-5 w-5" />Take picture<input type="file" accept="image/*" capture="environment" hidden onChange={add} /></label>
          <label className={pick}><ImageIcon className="h-5 w-5" />Photos<input type="file" accept="image/*" multiple hidden onChange={add} /></label>
          <label className={pick}><FileText className="h-5 w-5" />Document<input type="file" accept={DOC_TYPES} multiple hidden onChange={add} /></label>
        </div>
      ) : null}
      <div className="flex items-end gap-2">
        <button type="button" aria-label="Attach photo or document" aria-expanded={menu} onClick={() => setMenu(!menu)} className={"btn h-11 w-11 shrink-0 p-0 " + (menu ? "btn-primary" : "btn-secondary")}><Plus className={"h-5 w-5 transition-transform " + (menu ? "rotate-45" : "")} /></button>
        <textarea name="body" required={!files.length} rows={1} placeholder={files.length ? "Add a note (optional)" : "Type a message"} className="input min-h-11 flex-1 resize-none"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
        <SendBtn />
      </div>
      {state.error || warn ? <p role="alert" className="text-xs text-red-700">{state.error ?? warn}</p> : null}
    </form>
  );
}
