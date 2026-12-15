import Link from "next/link";
import path from "path";
import { ChevronLeft, FileText } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ROLE_LABELS, isFieldOnly } from "@/lib/rbac";
import { addDays, today } from "@/lib/dates";
import { cleanRel } from "@/lib/sharepoint";
import { Card, Empty, Field } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { SendPicker } from "@/components/SendPicker";
import { fileSize } from "@/components/DocList";
import { messageDirectory } from "@/services/team";
import { sendDocumentAction } from "@/app/actions/team";

/** Only same-site paths as the back link. */
const safeBack = (b?: string) => (b && b.startsWith("/") && !b.startsWith("//") ? b : "/documents");

// Send one document (from the app, or a file on the P: drive) to any people picked.
export default async function SendDocumentPage({ searchParams }: { searchParams: Promise<{ version?: string; path?: string; job?: string; back?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const back = safeBack(sp.back);
  let title = "";
  let detail = "";
  let projectId = sp.job || null;
  if (sp.version) {
    const v = await prisma.documentVersion.findUnique({ where: { id: sp.version }, include: { document: { include: { project: { select: { id: true } } } } } });
    if (v) {
      title = v.document.title;
      detail = `${v.fileName} · ${fileSize(v.sizeBytes)} · rev ${v.revision}`;
      projectId = v.document.project?.id ?? projectId;
    }
  } else if (sp.path) {
    title = path.basename(cleanRel(sp.path));
    detail = `Project files (P:) · ${cleanRel(sp.path)}`;
  }
  const t0 = today();
  const [people, job] = await Promise.all([
    messageDirectory(user),
    projectId ? prisma.project.findUnique({ where: { id: projectId }, select: { number: true, members: { select: { userId: true } }, labourAssignments: { where: { date: { gte: addDays(t0, -14), lte: addDays(t0, 14) } }, select: { worker: { select: { userId: true } } } } } }) : null,
  ]);
  const onJob = new Set([...(job?.members.map((m) => m.userId) ?? []), ...(job?.labourAssignments.map((a) => a.worker.userId).filter(Boolean) as string[] ?? [])]);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href={back} className="flex items-center gap-1 text-sm text-slate-600"><ChevronLeft className="h-4 w-4" /> Back</Link>
      <h1 className="text-xl font-semibold">Send a document</h1>
      {!title ? <Empty>That document wasn&apos;t found. Go back and pick it again.</Empty> : (
        <Card>
          <div className="mb-4 flex items-start gap-3 rounded-md bg-slate-50 p-3">
            <FileText className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
            <div className="min-w-0"><div className="font-medium">{title}</div><div className="truncate text-xs text-slate-500">{detail}</div></div>
          </div>
          <ActionForm action={sendDocumentAction} className="space-y-4">
            {sp.version ? <input type="hidden" name="versionId" value={sp.version} /> : <input type="hidden" name="path" value={sp.path} />}
            <SendPicker jobLabel={job?.number} people={people.map((p) => ({ id: p.id, name: p.name, sub: [p.trade ?? ROLE_LABELS[p.role], p.sites].filter(Boolean).join(" · "), field: isFieldOnly(p.role), onJob: onJob.has(p.id) }))} />
            <Field label="Note (optional)"><textarea name="note" rows={2} maxLength={2000} placeholder="e.g. Updated panel schedule, use this one from tomorrow" className="input" /></Field>
            <Submit className="btn btn-primary w-full" pendingText="Sending…">Send</Submit>
          </ActionForm>
        </Card>
      )}
      <p className="text-xs text-slate-500">They get an alert and can open the file on their phone from Messages or My Documents, whatever job they&apos;re on.</p>
    </div>
  );
}
