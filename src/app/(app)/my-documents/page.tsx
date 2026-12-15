import Link from "next/link";
import { Download, FileText, Image as ImageIcon } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/dates";
import { Empty } from "@/components/ui";
import { fileSize } from "@/components/DocList";
import { documentsSentToMe } from "@/services/team";

// Every file someone sent me in a chat, in one list (drawings, schedules, forms…).
export default async function MyDocumentsPage() {
  const user = await requireUser();
  const docs = await documentsSentToMe(user);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold">My Documents</h1>
        <p className="text-sm text-slate-500">Files the office and your co-workers sent you. Tap one to open it.</p>
      </div>
      {docs.length === 0 ? <Empty>Nothing sent to you yet.</Empty> : (
        <ul className="card divide-y divide-slate-100">
          {docs.map((d) => {
            const Icon = d.mimeType.startsWith("image/") ? ImageIcon : FileText;
            return (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                <Icon className="h-6 w-6 shrink-0 text-slate-500" />
                <a href={`/api/message-files/${d.id}?inline=1`} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-brand-700">{d.fileName}</span>
                  <span className="block text-xs text-slate-500">From {d.from} · {fmtDateTime(d.at)} · {fileSize(d.size)}</span>
                  {d.note ? <span className="block truncate text-xs text-slate-700">{d.note}</span> : null}
                </a>
                <Link href={`/messages/${d.conversationId}`} className="btn btn-ghost btn-sm text-xs">Chat</Link>
                <a href={`/api/message-files/${d.id}`} className="btn btn-ghost btn-sm" aria-label="Download"><Download className="h-4 w-4" /></a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
