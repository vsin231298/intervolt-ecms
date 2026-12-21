import Link from "next/link";
import { inviteFor } from "@/lib/auth";
import { activeHoliday } from "@/services/holidays";
import { HolidayColours, HolidayScene } from "@/components/HolidayTheme";
import { ActionForm, Submit } from "@/components/ActionForm";
import { acceptInviteAction } from "@/app/actions/auth";

export const metadata = { title: "Create your password" };

/** Public page behind a one-time invite link: the person picks their own password and is signed in. */
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await inviteFor(token);
  const { theme } = await activeHoliday();
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-900 to-slate-900 p-4">
      {theme ? <><HolidayColours holiday={theme} /><HolidayScene holiday={theme} /></> : null}
      <div className="relative w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="inline-block rounded-lg bg-white px-5 py-3 shadow">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo.png" alt="Intervolt Electric Ltd." className="h-16 w-auto" />
          </div>
        </div>
        <div className="card p-6">
          {link ? (
            <>
              <h1 className="text-lg font-semibold">Welcome, {link.user.name.split(" ")[0]}</h1>
              <p className="mb-4 mt-1 text-sm text-slate-600">Create a password for <b>{link.user.email}</b>. You&apos;ll use it to sign in to the Intervolt app.</p>
              <ActionForm action={acceptInviteAction} resetOnSuccess={false} className="space-y-4">
                <input type="hidden" name="token" value={token} />
                <input type="hidden" name="email" value={link.user.email} autoComplete="username" />
                <label className="block"><span className="label">New password</span><input name="password" type="password" autoComplete="new-password" required minLength={10} className="input" /></label>
                <label className="block"><span className="label">Type it again</span><input name="confirm" type="password" autoComplete="new-password" required className="input" /></label>
                <p className="text-xs text-slate-500">At least 10 characters, with letters and numbers.</p>
                <Submit className="btn btn-primary w-full" pendingText="Saving…">Create password and sign in</Submit>
              </ActionForm>
            </>
          ) : (
            <>
              <h1 className="text-lg font-semibold">This link no longer works</h1>
              <p className="mt-2 text-sm text-slate-600">It has already been used or has expired. Ask the office to send you a new link, or sign in if you already made a password.</p>
              <Link href="/login" className="btn btn-primary mt-4 w-full">Go to sign in</Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
