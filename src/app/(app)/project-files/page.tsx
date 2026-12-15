import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { PageHeader } from "@/components/ui";
import { SharePointBrowser } from "@/components/SharePointBrowser";

// The office P: drive (\\voltdc2016\Projects), read live. Office only.
export default async function ProjectFilesPage({ searchParams }: { searchParams: Promise<{ path?: string }> }) {
  const user = await requireUser();
  if (!can(user.role, "documents.view")) redirect("/forbidden");
  const sp = await searchParams;
  return (
    <div className="space-y-6">
      <PageHeader title="Project files" subtitle="The P: drive, live. Changes made on the PC show here after a refresh, and changes made here show on the PC straight away." />
      <SharePointBrowser top="" rel={sp.path ?? ""} href={(rel) => `/project-files?path=${encodeURIComponent(rel)}`} edit />
    </div>
  );
}
