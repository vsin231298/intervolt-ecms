import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, CheckCheck, ChevronLeft, FileText } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/errors";
import { openConversation } from "@/services/team";
import { sendMessageAction } from "@/app/actions/team";
import { ChatBox, AutoRefresh } from "@/components/Chat";

const when = (d: Date) => d.toLocaleString("en-US", { timeZone: process.env.APP_TIMEZONE || "America/Toronto", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const isPic = (a: { mimeType: string }) => /^image\/(png|jpe?g|gif|webp|bmp)$/.test(a.mimeType);
const kb = (n: number) => (n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const c = await openConversation(user, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3">
      <AutoRefresh seconds={10} />
      <div className="flex items-center gap-2">
        <Link href="/messages" aria-label="Back" className="rounded p-1 text-slate-600 hover:bg-slate-100"><ChevronLeft className="h-5 w-5" /></Link>
        <div>
          <h1 className="text-lg font-semibold leading-tight">{c.title}</h1>
          {c.members.length > 2 ? <div className="text-xs text-slate-500">{c.members.map((m) => c.names.get(m.userId)?.split(" ")[0]).filter(Boolean).join(", ")}</div> : null}
          <div className={`flex items-center gap-1.5 text-xs ${c.status.online ? "text-emerald-600" : "text-slate-500"}`}>
            {c.status.online ? <span className="h-2 w-2 rounded-full bg-emerald-500" /> : null}{c.status.label}
          </div>
        </div>
      </div>
      <div className="card min-h-[50vh] space-y-3 p-4">
        {c.messages.length === 0 ? <p className="text-sm text-slate-500">Say hello.</p> : c.messages.map((m, i) => {
          const mine = m.authorId === user.id;
          const read = mine ? c.readers(m) : [];
          const seen = mine && read.length === c.others && c.others > 0;
          const lastMine = mine && !c.messages.slice(i + 1).some((x) => x.authorId === user.id);
          return (
            <Fragment key={m.id}>
            <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${mine ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-900"}`}>
                {!mine && c.members.length > 2 ? <div className="text-xs font-semibold text-slate-600">{c.names.get(m.authorId) ?? "Removed user"}</div> : null}
                {m.attachments.length ? (
                  <div className="mb-1 space-y-1">
                    {m.attachments.filter(isPic).length ? (
                      <div className="grid grid-cols-2 gap-1">{m.attachments.filter(isPic).map((a) => (
                        <a key={a.id} href={`/api/message-files/${a.id}?inline=1`} target="_blank" rel="noreferrer"><img src={`/api/message-files/${a.id}?inline=1`} alt={a.fileName} className="h-32 w-full rounded-lg object-cover" /></a>
                      ))}</div>
                    ) : null}
                    {m.attachments.filter((a) => !isPic(a)).map((a) => (
                      <a key={a.id} href={`/api/message-files/${a.id}${a.mimeType === "application/pdf" ? "?inline=1" : ""}`} target="_blank" rel="noreferrer" className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${mine ? "bg-white/15" : "bg-white"}`}>
                        <FileText className="h-4 w-4 shrink-0" /><span className="truncate underline">{a.fileName}</span><span className="shrink-0 opacity-70">{kb(a.size)}</span>
                      </a>
                    ))}
                  </div>
                ) : null}
                {m.body ? <div className="whitespace-pre-line break-words">{m.body}</div> : null}
                <div className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${mine ? "text-white/70" : "text-slate-400"}`}>
                  {when(m.createdAt)}
                  {mine ? (seen ? <CheckCheck className="h-4 w-4 text-sky-300" strokeWidth={2.5} aria-label="Seen" /> : <Check className="h-3.5 w-3.5" aria-label="Sent" />) : null}
                </div>
              </div>
            </div>
            {lastMine ? (
              <div className="-mt-2 text-right text-[11px] text-slate-500">
                {seen ? (c.others > 1 ? "Seen by everyone" : "Seen") : read.length ? `Seen by ${read.map((u) => c.names.get(u)?.split(" ")[0]).join(", ")}` : "Sent"}
              </div>
            ) : null}
            </Fragment>
          );
        })}
        <div id="end" />
      </div>
      <ChatBox action={sendMessageAction} conversationId={c.id} />
    </div>
  );
}
