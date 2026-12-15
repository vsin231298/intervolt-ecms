import Link from "next/link";
import { ArrowUp, Download, FileText, Folder, FolderPlus, MoreHorizontal, Upload } from "lucide-react";
import { ActionForm, Submit } from "./ActionForm";
import { pfDeleteAction, pfFolderAction, pfMoveAction, pfRenameAction, pfUploadAction } from "@/app/actions/projectFiles";
import { fmtDateTime } from "@/lib/dates";
import { cleanRel, listFolder, sharePointReady, sharePointWritable } from "@/lib/sharepoint";
import { fileSize } from "./DocList";
import { Empty, Notice } from "./ui";

/**
 * Browse SharePoint (the OneDrive-synced folder on the office PC).
 * `top` is the highest folder this view can reach (a job's folder, or "" for everything).
 */
export async function SharePointBrowser({ top, rel, href, actions, fileAction, edit = false }: { top: string; rel: string; href: (rel: string) => string; actions?: (rel: string) => React.ReactNode; fileAction?: (rel: string) => React.ReactNode; edit?: boolean }) {
  if (!(await sharePointReady())) {
    return <Notice tone="amber">Project files aren&apos;t connected yet. See &quot;Project files&quot; in .env.production.example on the office PC.</Notice>;
  }
  const root = cleanRel(top);
  let here = cleanRel(rel);
  if (root && here !== root && !here.startsWith(root + "/")) here = root;
  let entries;
  try {
    entries = await listFolder(here);
  } catch {
    return <Notice tone="amber">Folder &quot;{here || "Project files"}&quot; not found. It may have been renamed or moved on the server.</Notice>;
  }
  const canEdit = edit && (await sharePointWritable());
  const parts = here.split("/").filter(Boolean);
  const skip = root ? root.split("/").length - 1 : -1;
  const crumbs = [{ label: root ? parts[skip] : "Project files", rel: root }, ...parts.slice(skip + 1).map((p, i) => ({ label: p, rel: parts.slice(0, skip + 2 + i).join("/") }))];
  return (
    <div className="card">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-4 py-3 text-sm">
        {crumbs.length > 1 ? <Link className="btn btn-secondary btn-sm mr-2" href={href(crumbs[crumbs.length - 2].rel)} aria-label="Up one folder"><ArrowUp className="h-4 w-4" /> Up</Link> : null}
        {crumbs.map((c, i) => (
          <span key={c.rel + i} className="flex items-center gap-1">
            {i ? <span className="text-slate-400">/</span> : null}
            {i === crumbs.length - 1 ? <span className="font-semibold">{c.label}</span> : <Link className="link" href={href(c.rel)}>{c.label}</Link>}
          </span>
        ))}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {actions ? actions(here) : null}
          {canEdit ? (
            <>
              <details className="relative">
                <summary className="btn btn-primary btn-sm cursor-pointer list-none"><Upload className="h-4 w-4" /> Upload</summary>
                <div className="absolute right-0 z-20 mt-1 w-80 rounded-md border border-slate-200 bg-white p-3 shadow-lg">
                  <ActionForm action={pfUploadAction} className="space-y-2">
                    <input type="hidden" name="dir" value={here} />
                    <input type="file" name="files" multiple required className="block w-full text-sm" />
                    <p className="text-xs text-slate-500">Saved into {crumbs[crumbs.length - 1].label}. A file with the same name is kept, the new one gets (2) added.</p>
                    <Submit className="btn btn-primary btn-sm" pendingText="Uploading…">Upload</Submit>
                  </ActionForm>
                </div>
              </details>
              <details className="relative">
                <summary className="btn btn-secondary btn-sm cursor-pointer list-none"><FolderPlus className="h-4 w-4" /> New folder</summary>
                <div className="absolute right-0 z-20 mt-1 w-72 rounded-md border border-slate-200 bg-white p-3 shadow-lg">
                  <ActionForm action={pfFolderAction} className="flex gap-2">
                    <input type="hidden" name="dir" value={here} />
                    <input name="name" required placeholder="Folder name" className="input" aria-label="Folder name" />
                    <Submit className="btn btn-primary btn-sm" pendingText="…">Make</Submit>
                  </ActionForm>
                </div>
              </details>
            </>
          ) : null}
        </span>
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
              {canEdit ? <EntryMenu rel={e.rel} name={e.name} folder={e.folder} here={here} /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Rename / move / delete for one file or folder. */
function EntryMenu({ rel, name, folder, here }: { rel: string; name: string; folder: boolean; here: string }) {
  return (
    <details className="relative">
      <summary className="btn btn-ghost btn-sm cursor-pointer list-none" aria-label={`Change ${name}`}><MoreHorizontal className="h-4 w-4" /></summary>
      <div className="absolute right-0 z-20 mt-1 w-80 space-y-3 rounded-md border border-slate-200 bg-white p-3 text-sm shadow-lg">
        <ActionForm action={pfRenameAction} resetOnSuccess={false} className="space-y-1">
          <input type="hidden" name="path" value={rel} />
          <span className="label">Rename</span>
          <div className="flex gap-2">
            <input name="name" required defaultValue={name} className="input" aria-label="New name" />
            <Submit className="btn btn-secondary btn-sm" pendingText="…">Save</Submit>
          </div>
        </ActionForm>
        <ActionForm action={pfMoveAction} resetOnSuccess={false} className="space-y-1">
          <input type="hidden" name="path" value={rel} />
          <span className="label">Move to folder</span>
          <div className="flex gap-2">
            <input name="dest" defaultValue={here} placeholder="e.g. Projects/WO-2026-0142/Drawings" className="input" aria-label="Destination folder" />
            <Submit className="btn btn-secondary btn-sm" pendingText="…">Move</Submit>
          </div>
          <p className="text-xs text-slate-500">Type the folder path as it shows at the top of this page, separated by /. Leave empty for the top level.</p>
        </ActionForm>
        <ActionForm action={pfDeleteAction} className="space-y-1 border-t border-slate-100 pt-3">
          <input type="hidden" name="path" value={rel} />
          <label className="flex items-center gap-2 text-red-700"><input type="checkbox" required /> Yes, delete this {folder ? "folder" : "file"} from the server</label>
          {folder ? <p className="text-xs text-slate-500">Only empty folders can be deleted.</p> : null}
          <Submit className="btn btn-sm bg-red-600 text-white hover:bg-red-700" pendingText="Deleting…">Delete</Submit>
        </ActionForm>
      </div>
    </details>
  );
}
