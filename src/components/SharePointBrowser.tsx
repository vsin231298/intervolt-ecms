import Link from "next/link";
import { Download, FileText, Folder } from "lucide-react";
import { fmtDateTime } from "@/lib/dates";
import { cleanRel, listFolder, sharePointReady } from "@/lib/sharepoint";
import { fileSize } from "./DocList";
import { Empty, Notice } from "./ui";

/**
 * Browse SharePoint (the OneDrive-synced folder on the office PC).
 * `top` is the highest folder this view can reach (a job's folder, or "" for everything).
 */
export async function SharePointBrowser({ top, rel, href, actions, fileAction }: { top: string; rel: string; href: (rel: string) => string; actions?: (rel: string) => React.ReactNode; fileAction?: (rel: string) => React.ReactNode }) {
  if (!(await sharePointReady())) {
    return <Notice tone="amber">SharePoint isn&apos;t connected yet. On the office PC, set SHAREPOINT_DIR in .env to the OneDrive SharePoint folder and run docker compose up -d.</Notice>;
  }
  const root = cleanRel(top);
  let here = cleanRel(rel);
  if (root && here !== root && !here.startsWith(root + "/")) here = root;
  let entries;
  try {
    entries = await listFolder(here);
  } catch {
    return <Notice tone="amber">Folder &quot;{here || "SharePoint"}&quot; not found. It may have been renamed or moved in SharePoint.</Notice>;
  }
  const parts = here.split("/").filter(Boolean);
  const skip = root ? root.split("/").length - 1 : -1;
  const crumbs = [{ label: root ? parts[skip] : "SharePoint", rel: root }, ...parts.slice(skip + 1).map((p, i) => ({ label: p, rel: parts.slice(0, skip + 2 + i).join("/") }))];
  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-4 py-3 text-sm">
        {crumbs.map((c, i) => (
          <span key={c.rel + i} className="flex items-center gap-1">
            {i ? <span className="text-slate-400">/</span> : null}
            {i === crumbs.length - 1 ? <span className="font-semibold">{c.label}</span> : <Link className="link" href={href(c.rel)}>{c.label}</Link>}
          </span>
        ))}
        {actions ? <span className="ml-auto">{actions(here)}</span> : null}
      </div>
      {entries.length === 0 ? <div className="p-4"><Empty>This folder is empty.</Empty></div> : (
        <ul className="divide-y divide-slate-100">
          {entries.map((e) => (
            <li key={e.rel} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              {e.folder ? <Folder className="h-4 w-4 shrink-0 text-amber-500" /> : <FileText className="h-4 w-4 shrink-0 text-slate-400" />}
              {e.folder
                ? <Link className="link min-w-0 flex-1 truncate font-medium" href={href(e.rel)}>{e.name}</Link>
                : <a className="link min-w-0 flex-1 truncate" href={`/api/sharepoint?path=${encodeURIComponent(e.rel)}&inline=1`} target="_blank" rel="noreferrer">{e.name}</a>}
              {!e.folder ? <span className="hidden whitespace-nowrap text-xs text-slate-500 sm:block">{fileSize(e.size)} · {fmtDateTime(e.modified)}</span> : null}
              {!e.folder && fileAction ? fileAction(e.rel) : null}
              {!e.folder ? <a className="btn btn-ghost btn-sm" href={`/api/sharepoint?path=${encodeURIComponent(e.rel)}`} aria-label={`Download ${e.name}`}><Download className="h-4 w-4" /></a> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
