import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { can, isFieldOnly } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { Card, Notice, PageHeader } from "@/components/ui";
import { LetterheadForm, type LetterInitial } from "@/components/LetterheadForm";
import { coLetter } from "@/lib/coLetter";

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ co?: string; job?: string }> }) {
  const user = await requireUser("jobs.view");
  if (isFieldOnly(user.role)) redirect("/forbidden");
  const sp = await searchParams;
  const projects = await prisma.project.findMany({
    where: { stage: { not: "CLOSED" } },
    orderBy: { number: "desc" },
    take: 500,
    select: { id: true, number: true, name: true, client: { select: { name: true, address: true } } },
  });
  const jobs = projects.map((p) => ({ id: p.id, number: p.number, name: p.name, to: [p.client?.name, p.client?.address].filter(Boolean).join("\n") }));

  let initial: LetterInitial = {};
  if (sp.co && can(user.role, "change.edit")) {
    const co = await prisma.changeOrder.findUnique({ where: { id: sp.co }, include: { project: { include: { client: true } }, lines: { orderBy: { id: "asc" } } } });
    if (co) {
      const l = coLetter(co);
      initial = {
        ...l,
        jobId: co.projectId,
        lines: l.lines.map((x) => ({ description: x.description, qty: x.qty != null ? String(x.qty) : "", unit: x.unit ?? "", unitPrice: x.unitPrice != null ? String(x.unitPrice) : "", amount: x.qty == null ? String(x.amount) : "" })),
        hst: false,
      };
    }
  } else if (sp.job) {
    const j = jobs.find((x) => x.id === sp.job);
    if (j) initial = { jobId: j.id, projectNo: j.number, project: j.name, to: j.to };
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Templates" subtitle="Fill in the details and get a PDF on the Intervolt letterhead." />
      <Card title="Change order / estimate (letterhead)">
        <LetterheadForm jobs={jobs} initial={initial} />
      </Card>
      <Notice>Panel schedule: coming next, once we have your panel schedule template.</Notice>
    </div>
  );
}
