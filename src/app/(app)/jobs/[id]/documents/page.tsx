import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { DocumentLibrary } from "@/components/DocumentLibrary";
import { SharePointBrowser } from "@/components/SharePointBrowser";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Card, Tabs } from "@/components/ui";
import { sharePointReady, suggestFolders } from "@/lib/sharepoint";
import { linkSharePointAction, shareSharePointFileAction } from "@/app/actions/documents";

export default async function JobDocuments({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const actor = await requireUser("documents.view");
  const { id } = await params;
  const sp = await searchParams;
  const base = `/jobs/${id}/documents`;
  const tabs = <Tabs current={sp.tab === "sharepoint" ? "sharepoint" : "app"} items={[{ key: "app", label: "In the app", href: base }, { key: "sharepoint", label: "Project files (P:)", href: `${base}?tab=sharepoint` }]} />;
  if (sp.tab !== "sharepoint") return <div>{tabs}<DocumentLibrary actor={actor} projectId={id} sp={sp} basePath={base} /></div>;

  const p = await prisma.project.findUniqueOrThrow({ where: { id }, select: { id: true, number: true, sharePointPath: true } });
  const canLink = can(actor.role, "documents.upload");
  const picking = !p.sharePointPath || sp.pick === "1";
  const href = (rel: string) => `${base}?tab=sharepoint${picking && p.sharePointPath ? "&pick=1" : ""}&path=${encodeURIComponent(rel)}`;
  const useHere = (rel: string) => canLink && rel ? (
    <ActionForm action={linkSharePointAction} showSuccess={false}>
      <input type="hidden" name="projectId" value={id} /><input type="hidden" name="path" value={rel} />
      <Submit className="btn btn-primary btn-sm" pendingText="…">Use this folder for {p.number}</Submit>
    </ActionForm>
  ) : null;
  const suggestions = picking && (await sharePointReady()) ? await suggestFolders(p.number) : [];
  return (
    <div className="space-y-4">
      {tabs}
      {picking ? (
        <Card title={p.sharePointPath ? "Change this job's project folder" : "Link this job to its project folder"}>
          <p className="text-sm text-slate-600">Open the job&apos;s folder below and click <b>Use this folder</b>. Only the office sees these files; share single files with the crew, or send them to anyone with <b>Send to…</b>.</p>
          {suggestions.length ? (
            <div className="mt-3 space-y-2">
              <div className="text-sm font-medium">Folders that mention {p.number}:</div>
              {suggestions.map((s) => <div key={s} className="flex items-center gap-3 text-sm"><Link className="link" href={href(s)}>{s}</Link>{useHere(s)}</div>)}
            </div>
          ) : null}
          {p.sharePointPath ? <p className="mt-3 text-sm"><Link className="link" href={`${base}?tab=sharepoint`}>Cancel</Link></p> : null}
        </Card>
      ) : null}
      <SharePointBrowser top={picking ? "" : p.sharePointPath!} rel={sp.path ?? (picking ? "" : p.sharePointPath!)} href={href} edit={!picking}
        fileAction={!picking ? (rel) => (
          <div className="flex items-center gap-1">
            {canLink ? (
              <ActionForm action={shareSharePointFileAction}>
                <input type="hidden" name="projectId" value={id} /><input type="hidden" name="path" value={rel} />
                <Submit className="btn btn-ghost btn-sm whitespace-nowrap text-xs" pendingText="…">Share with crew</Submit>
              </ActionForm>
            ) : null}
            <Link className="btn btn-ghost btn-sm whitespace-nowrap text-xs" href={`/send-document?path=${encodeURIComponent(rel)}&job=${id}&back=${encodeURIComponent(href(rel.split("/").slice(0, -1).join("/")))}`}>Send to…</Link>
          </div>
        ) : undefined}
        actions={(rel) => picking ? useHere(rel) : canLink ? <Link className="btn btn-ghost btn-sm" href={`${base}?tab=sharepoint&pick=1&path=${encodeURIComponent(p.sharePointPath!)}`}>Change folder</Link> : null} />
    </div>
  );
}
