import { Heartbeat } from "@/components/Heartbeat";
import Link from "next/link";
import { BackButton } from "@/components/BackButton";
import { redirect } from "next/navigation";
import { Bell, Search, LogOut, KeyRound } from "lucide-react";
import { currentUser } from "@/lib/auth";
import { can, isFieldOnly, ROLE_LABELS } from "@/lib/rbac";
import { unreadAnnouncements, unreadConversations } from "@/services/team";
import { isMaterialOffice } from "@/services/materials";
import { prisma } from "@/lib/db";
import { Sidebar, type NavItem } from "@/components/Sidebar";
import { logoutAction } from "@/app/actions/auth";
import { activeHoliday } from "@/services/holidays";
import { HolidayBand, HolidayColours } from "@/components/HolidayTheme";
import { DayChange } from "@/components/DayChange";
import { StopPreview } from "@/components/HolidayEditor";
import { TZ } from "@/lib/dates";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const unread = await prisma.notification.count({ where: { userId: user.id, readAt: null } });
  const r = user.role;
  const [annUnread, msgUnread, linkedWorker, pendingOff] = await Promise.all([
    unreadAnnouncements(user.id),
    unreadConversations(user.id),
    prisma.worker.count({ where: { userId: user.id, active: true } }),
    can(r, "labour.schedule") ? prisma.timeOff.count({ where: { status: "PENDING" } }) : 0,
  ]);
  const woReview = !isFieldOnly(r) && can(r, "jobs.view") ? await prisma.workOrderSignoff.count({ where: { reviewedAt: null } }) : 0;
  const readyToBill = can(r, "billing.edit") ? await prisma.billingSheet.count({ where: { status: "READY" } }) : 0;
  const matOffice = isMaterialOffice(user);
  const matPending = matOffice ? await prisma.materialRequest.count({ where: { status: "REQUESTED" } }) : 0;
  const matDelivered = can(r, "field.use") ? await prisma.materialRequest.count({ where: { requestedById: user.id, status: "DELIVERED" } }) : 0;
  const holiday = await activeHoliday(user);
  const items: NavItem[] = [];
  const add = (cond: boolean, it: NavItem) => cond && items.push(it);
  const office = !isFieldOnly(r);
  add(office, { href: "/dashboard", label: "Dashboard", icon: "LayoutDashboard" });
  add(can(r, "jobs.view"), { href: "/leads", label: "Leads & Tenders", icon: "Target", section: "Work" });
  add(can(r, "jobs.view"), { href: "/tracker", label: "Job Tracker", icon: "SearchCheck", section: "Work" });
  add(can(r, "jobs.view"), { href: "/jobs", label: "Jobs", icon: "Briefcase", section: "Work" });
  add(can(r, "documents.view"), { href: "/project-files", label: "Project files", icon: "HardDrive", section: "Work" });
  add(office && can(r, "jobs.view"), { href: "/templates", label: "Templates", icon: "FileText", section: "Work" });
  add(can(r, "jobs.view"), { href: "/claims", label: "Claims & Submittals", icon: "FileStack", section: "Work" });
  add(can(r, "jobs.view") || can(r, "procurement.edit"), { href: "/procurement", label: "Procurement", icon: "ShoppingCart", section: "Work" });
  add(office, { href: "/calendar", label: "Calendar", icon: "CalendarDays", section: "People & Time" });
  add(can(r, "labour.schedule") || can(r, "jobs.view"), { href: "/schedule", label: "Employee Schedule", icon: "Users", section: "People & Time" });
  add(can(r, "time.manage") || can(r, "time.submit") || can(r, "time.view"), { href: "/timesheets", label: "Timesheets", icon: "Clock", section: "People & Time" });
  add(can(r, "workers.edit") || can(r, "jobs.view"), { href: "/people", label: "Employees", icon: "HardHat", section: "People & Time" });
  // Office: what the guys sent in.
  add(office && can(r, "jobs.view"), { href: "/work-orders", label: "Work Orders", icon: "ClipboardList", section: "People & Time", badge: woReview || undefined });
  add(office && matOffice, { href: "/materials", label: "Material", icon: "Package", section: "People & Time", badge: matPending || undefined });
  add(office && (can(r, "project.manage") || can(r, "billing.edit")), { href: "/billing", label: "Billing", icon: "Receipt", section: "People & Time", badge: readyToBill || undefined });
  add(office && can(r, "labour.schedule"), { href: "/schedule?view=timeoff", label: "Time Off Requests", icon: "CalendarX", section: "People & Time", badge: pendingOff || undefined });
  // Field: only for people who clock in (field staff, or office staff linked to an employee).
  const clocksIn = can(r, "field.use") && (!office || linkedWorker > 0);
  add(clocksIn, { href: "/field", label: "Field App", icon: "Smartphone", section: "People & Time" });
  add(clocksIn, { href: "/field/materials", label: office ? "My Material Requests" : "Material", icon: "Package", section: "People & Time", badge: matDelivered || undefined });
  add(clocksIn, { href: "/my-work-orders", label: "My Work Orders", icon: "ClipboardList", section: "People & Time" });
  add(clocksIn, { href: "/time-off", label: office ? "My Time Off" : "Time Off", icon: "CalendarX", section: "People & Time" });
  add(true, { href: "/announcements", label: "Announcements", icon: "Megaphone", section: "People & Time", badge: annUnread || undefined });
  add(true, { href: "/messages", label: "Messages", icon: "MessageSquare", section: "People & Time", badge: msgUnread || undefined });
  add(!office, { href: "/my-documents", label: "My Documents", icon: "FolderOpen", section: "People & Time" });
  add(can(r, "financials.view"), { href: "/finance", label: "Finance", icon: "Wallet", section: "Company" });
  add(can(r, "documents.view") || can(r, "company.documents"), { href: "/documents", label: "Documents", icon: "FolderOpen", section: "Company" });
  add(can(r, "jobs.view"), { href: "/directory", label: "Clients & Suppliers", icon: "Building2", section: "Company" });
  add(can(r, "reports.view"), { href: "/reports", label: "Reports", icon: "BarChart3", section: "Company" });
  add(can(r, "admin.users"), { href: "/admin/users", label: "Users & Roles", icon: "UserCog", section: "Admin" });
  add(can(r, "admin.settings"), { href: "/admin/settings", label: "Settings", icon: "Settings", section: "Admin" });
  add(can(r, "admin.settings"), { href: "/admin/holidays", label: "Holiday Themes", icon: "PartyPopper", section: "Admin" });
  add(can(r, "admin.audit"), { href: "/admin/audit", label: "Audit Log", icon: "ShieldCheck", section: "Admin" });

  return (
    <div className="min-h-screen">
      {holiday.theme ? <HolidayColours holiday={holiday.theme} /> : null}
      <Sidebar items={items} />
      <Heartbeat />
      <DayChange timeZone={TZ} />
      <div className="lg:pl-60">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 pl-14 backdrop-blur lg:pl-6">
          <BackButton home={office ? "/dashboard" : "/field"} />
          {office ? (
            <form action="/search" className="relative max-w-md flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input name="q" placeholder="Search jobs, WO #, POs, RFIs, invoices, documents…" className="input pl-9" aria-label="Global search" />
            </form>
          ) : <div className="flex-1 text-sm font-semibold text-slate-700">Intervolt Field</div>}
          <div className="ml-auto flex items-center gap-1">
            <Link href="/notifications" className="relative rounded-md p-2 text-slate-600 hover:bg-slate-100" aria-label="Notifications">
              <Bell className="h-5 w-5" />
              {unread ? <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-500 px-1 text-center text-[11px] font-semibold text-white">{unread > 99 ? "99+" : unread}</span> : null}
            </Link>
            <details className="relative">
              <summary className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-100">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{user.name.split(" ").map((p) => p[0]).slice(0, 2).join("")}</span>
                <span className="hidden text-left sm:block">
                  <span className="block text-sm font-medium leading-tight">{user.name}</span>
                  <span className="block text-xs text-slate-500">{ROLE_LABELS[user.role]}</span>
                </span>
              </summary>
              <div className="absolute right-0 z-30 mt-2 w-52 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
                <Link href="/account" className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50"><KeyRound className="h-4 w-4" /> Change password</Link>
                <form action={logoutAction}>
                  <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"><LogOut className="h-4 w-4" /> Sign out</button>
                </form>
              </div>
            </details>
          </div>
        </header>
        {holiday.preview ? <StopPreview name={holiday.theme.name} /> : null}
        {holiday.theme ? <HolidayBand holiday={holiday.theme} /> : null}
        <main className="mx-auto max-w-[1500px] p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
