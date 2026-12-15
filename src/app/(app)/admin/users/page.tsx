import type { Role } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/dates";
import { ASSIGNABLE_ROLES, ROLE_LABELS, isOldRole } from "@/lib/rbac";
import { Badge, Card, Drawer, Field, PageHeader } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { addUserAction, inviteWorkerAction, passwordLinkAction, saveUserAction } from "@/app/actions/admin";
import { InviteForm, NewUserForm, PasswordLinkForm } from "@/components/InviteForm";
import { DeletePerson } from "@/components/DeletePerson";

const ROLE_HELP: Record<(typeof ASSIGNABLE_ROLES)[number], string> = {
  ADMIN: "Everything, including users and passwords, settings and the audit log",
  PROJECT_MANAGER: "All office work (jobs, schedule, billing, materials, reports) and the field app; not users, settings or audit log",
  ELECTRICIAN: "Field app only: their jobs, clock in/out, photos, material requests, work orders",
};

type U = { id: string; name: string; email: string; role: Role; phone: string | null; active: boolean };

function UserForm({ u }: { u?: U }) {
  return (
    <ActionForm action={saveUserAction} className="grid gap-3 sm:grid-cols-2" resetOnSuccess={!u}>
      {u ? <input type="hidden" name="userId" value={u.id} /> : null}
      <Field label="Name *"><input name="name" required defaultValue={u?.name} className="input" /></Field>
      <Field label="Email (login) *"><input type="email" name="email" required defaultValue={u?.email} className="input" /></Field>
      <Field label="Role *"><select name="role" required defaultValue={u && !isOldRole(u.role) ? u.role : u ? "" : "ELECTRICIAN"} className="input">{u && isOldRole(u.role) ? <option value="" disabled>Pick a role</option> : null}{ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></Field>
      <Field label="Phone"><input name="phone" defaultValue={u?.phone ?? ""} className="input" /></Field>
      <Field label={u ? "Reset password" : "Temporary password *"} hint="At least 10 characters" className="sm:col-span-2"><input type="password" name="password" required={!u} autoComplete="new-password" className="input" /></Field>
      {u ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={u.active} /> Active (unticking signs them out and blocks login)</label> : null}
      <div className="sm:col-span-2"><Submit>{u ? "Save" : "Create user"}</Submit></div>
    </ActionForm>
  );
}

export default async function UsersPage() {
  await requireUser("admin.users");
  const users = await prisma.user.findMany({ where: { email: { not: { endsWith: "@removed.invalid" } } }, orderBy: [{ active: "desc" }, { name: "asc" }], include: { worker: true, inviteLinks: { orderBy: { createdAt: "desc" }, take: 1 } } });
  const now = new Date();
  // Invited = no password yet. Joined = they set their own password (or have signed in).
  const joinState = (u: (typeof users)[number]) => {
    const l = u.inviteLinks[0];
    if (u.passwordHash !== "!") return { kind: "joined" as const, at: l?.usedAt ?? u.lastLoginAt };
    if (l && !l.usedAt && l.expiresAt < now) return { kind: "expired" as const, at: l.createdAt };
    return { kind: "invited" as const, at: l?.createdAt ?? u.createdAt };
  };
  const waiting = users.filter((u) => u.active && joinState(u).kind !== "joined").length;
  // Employees with no login yet (plus anyone invited in the last 30 minutes, so the invite message stays on screen).
  const recent = new Date(Date.now() - 30 * 60 * 1000);
  const noLogin = await prisma.worker.findMany({
    where: { OR: [{ userId: null }, { user: { createdAt: { gte: recent } } }] },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { user: { select: { email: true } }, _count: { select: { timeEntries: true } } },
  });
  const roles = ASSIGNABLE_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }));
  const old = users.filter((u) => u.active && isOldRole(u.role)).length;
  return (
    <div className="space-y-6">
      <PageHeader title="Users & Roles" actions={<Drawer label="Add user" className="btn btn-primary" wide><NewUserForm action={addUserAction} roles={ASSIGNABLE_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} /></Drawer>} />
      {old ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{old} active user(s) still have an old role. They keep their old access until you edit them and pick a role.</p> : null}
      {waiting ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{waiting} invited {waiting === 1 ? "person hasn't" : "people haven't"} created their password yet. You get a notification when someone joins.</p> : null}
      <Card bodyClass="overflow-x-auto">
        <table className="table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Employee profile</th><th>Last login</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.active ? "" : "text-slate-400"}>
                <td className="font-medium">{u.name}</td>
                <td>{u.email}</td>
                <td>{isOldRole(u.role) ? <span className="text-amber-700">{ROLE_LABELS[u.role]}: edit to pick a role</span> : ROLE_LABELS[u.role]}</td>
                <td className="text-xs">{u.worker ? u.worker.name : u.role === "ELECTRICIAN" ? <span className="text-amber-700">Not linked: link it in Employees</span> : "—"}</td>
                <td className="text-xs">{fmtDateTime(u.lastLoginAt)}</td>
                <td>{!u.active ? <Badge>Disabled</Badge> : (() => {
                  const j = joinState(u);
                  if (j.kind === "joined") return <span className="inline-flex flex-col"><Badge tone="green">Joined · Activated</Badge>{j.at ? <span className="mt-0.5 text-[11px] text-slate-500">{fmtDateTime(j.at)}</span> : null}</span>;
                  if (j.kind === "expired") return <span className="inline-flex flex-col"><Badge tone="red">Link expired</Badge><span className="mt-0.5 text-[11px] text-slate-500">Edit → send a new link</span></span>;
                  return <span className="inline-flex flex-col"><Badge tone="amber">Invited · not joined yet</Badge><span className="mt-0.5 text-[11px] text-slate-500">Sent {fmtDateTime(j.at)}</span></span>;
                })()}</td>
                <td><Drawer label="Edit" className="btn btn-ghost btn-sm" wide><UserForm u={u} />{u.active ? <div className="mt-4"><PasswordLinkForm action={passwordLinkAction} userId={u.id} name={u.name} email={u.email} /></div> : null}<div className="mt-4"><DeletePerson name={u.name} userId={u.id} /></div></Drawer></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title={`Employees without a login (${noLogin.filter((w) => !w.userId).length})`} bodyClass="overflow-x-auto">
        <p className="px-4 pt-3 text-sm text-slate-600">Give someone the field app: Invite creates their login, links it to their employee profile and makes them active. They get a link by email (and you can text it) to create their own password.</p>
        <table className="table">
          <thead><tr><th>Name</th><th>Trade</th><th>Phone</th><th>Past entries</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {noLogin.map((w) => (
              <tr key={w.id} className={w.active || w.userId ? "" : "text-slate-500"}>
                <td className="font-medium">{w.name}</td>
                <td className="text-xs">{w.trade}</td>
                <td className="text-xs">{w.phone ?? "—"}</td>
                <td className="text-xs">{w._count.timeEntries}</td>
                <td>{w.user ? <Badge tone="amber">Invited · {w.user.email}</Badge> : w.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</td>
                <td><Drawer label="Invite" className="btn btn-ghost btn-sm" wide><InviteForm action={inviteWorkerAction} workerId={w.id} name={w.name} phone={w.phone} roles={roles} invited={!!w.user} /></Drawer></td>
              </tr>
            ))}
            {noLogin.length === 0 ? <tr><td colSpan={6} className="text-sm text-slate-500">Every employee has a login.</td></tr> : null}
          </tbody>
        </table>
      </Card>
      <Card title="Roles">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">{ASSIGNABLE_ROLES.map((r) => <div key={r}><dt className="font-medium">{ROLE_LABELS[r]}</dt><dd className="text-slate-600">{ROLE_HELP[r]}</dd></div>)}</dl>
      </Card>
    </div>
  );
}
