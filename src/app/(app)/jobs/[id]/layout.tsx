import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CLOSE_REASON_LABELS, JOB_TYPE_LABELS, STAGE_LABELS } from "@/lib/workflow";
import { Badge, Notice, StatusBadge } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { changeWoNumberAction } from "@/app/actions/jobs";
import { JobTabs } from "@/components/JobTabs";
import { PriceBadge } from "@/components/PriceBadge";
import { can } from "@/lib/rbac";

export default async function JobLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const user = await requireUser("jobs.view");
  const { id } = await params;
  const p = await prisma.project.findUnique({
    where: { id },
    include: {
      client: true,
      projectManager: true,
      _count: {
        select: {
          rfis: { where: { status: "OPEN" } },
          changeOrders: { where: { status: { in: ["DRAFT", "SUBMITTED"] } } },
          deficiencies: { where: { status: { not: "COMPLETED" } } },
          tasks: { where: { status: { not: "DONE" } } },
          fieldUpdates: { where: { kind: "ISSUE", resolvedAt: null } },
        },
      },
    },
  });
  if (!p) notFound();
  const isProject = p.jobType === "PROJECT";
  const base = `/jobs/${p.id}`;
  const tabs = [
    { href: base, label: "Overview" },
    { href: `${base}/info`, label: "Info & Team" },
    { href: `${base}/documents`, label: "Documents" },
    ...(isProject ? [{ href: `${base}/estimates`, label: "Estimates & BOM" }, { href: `${base}/quotes`, label: "Supplier Quotes" }, { href: `${base}/submission`, label: "Tender Submission" }] : []),
    { href: `${base}/tasks`, label: "Schedule & Tasks", count: p._count.tasks },
    { href: `${base}/procurement`, label: "Purchase Orders" },
    ...(isProject || p.stage !== "EXECUTION" ? [{ href: `${base}/shop-drawings`, label: "Shop Drawings" }] : [{ href: `${base}/shop-drawings`, label: "Shop Drawings" }]),
    { href: `${base}/materials`, label: "Materials" },
    { href: `${base}/labour`, label: "Labour" },
    { href: `${base}/site`, label: "Site Reports", count: p._count.fieldUpdates },
    { href: `${base}/changes`, label: "RFIs, ESIs & Changes", count: p._count.rfis + p._count.changeOrders },
    { href: `${base}/billing`, label: "Billing & Payments" },
    { href: `${base}/inspections`, label: "Inspections & Commissioning", count: p._count.deficiencies },
    { href: `${base}/closeout`, label: "Closeout" },
    { href: `${base}/activity`, label: "Activity" },
  ];
  return (
    <div>
      <div className="mb-4">
        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <Link href={isProject && ["OPPORTUNITY", "UNDER_REVIEW", "ESTIMATING", "QUOTING", "READY_TO_SUBMIT", "SUBMITTED"].includes(p.stage) ? "/leads" : "/jobs"} className="hover:text-brand-600">{isProject && ["OPPORTUNITY", "UNDER_REVIEW", "ESTIMATING", "QUOTING", "READY_TO_SUBMIT", "SUBMITTED"].includes(p.stage) ? "Leads & tenders" : "Jobs"}</Link>
          <span>/</span>
          <span className="font-mono">{p.number}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold sm:text-2xl">{p.name}</h1>
          <StatusBadge status={p.stage === "CLOSED" && p.closeReason ? p.closeReason : p.stage} label={p.stage === "CLOSED" && p.closeReason ? `Closed · ${CLOSE_REASON_LABELS[p.closeReason]}` : STAGE_LABELS[p.stage]} />
          <Badge>{JOB_TYPE_LABELS[p.jobType]}</Badge>
          <PriceBadge status={p.priceStatus} amount={p.priceAmount} showMoney={can(user.role, "financials.view")} />
        </div>
        <div className="mt-1 text-sm text-slate-500">
          <span className="font-mono font-medium text-slate-700">{p.number}</span>
          {p.client ? <> · {p.client.name}</> : null}
          {p.location ? <> · {p.location}</> : null}
          {p.projectManager ? <> · PM {p.projectManager.name}</> : null}
        </div>
        {p.number.startsWith("NO-WO-") ? <div className="mt-2"><Notice tone="amber">This job has no work order number yet.{user.role === "ADMIN" ? " Use Change WO # to tag it." : " An admin can tag it."}</Notice></div> : null}
        {user.role === "ADMIN" && !p.mergedIntoId ? (
          <details className="mt-2 text-sm">
            <summary className="link cursor-pointer">Change WO #</summary>
            <ActionForm action={changeWoNumberAction} className="mt-2 flex max-w-xl flex-wrap items-end gap-2" resetOnSuccess={false}>
              <input type="hidden" name="projectId" value={p.id} />
              <label className="block"><span className="label">Work order number</span><input name="number" required defaultValue={p.number.startsWith("NO-WO-") ? "VOLT-WO-" : p.number} className="input font-mono" /></label>
              <label className="flex items-center gap-2 pb-2 text-xs"><input type="checkbox" name="merge" /> If that number is already a job, add this one to it</label>
              <Submit className="btn btn-primary btn-sm">Save</Submit>
            </ActionForm>
          </details>
        ) : null}
      </div>
      <JobTabs tabs={tabs} />
      {children}
    </div>
  );
}
