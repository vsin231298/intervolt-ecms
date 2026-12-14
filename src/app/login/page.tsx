import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { ActionForm, Submit } from "@/components/ActionForm";
import { loginAction } from "@/app/actions/auth";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await currentUser()) redirect("/");
  const { next } = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,#1e3962_0%,#0d2142_45%,#060f1f_100%)] p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="inline-block rounded-2xl bg-white px-6 py-4 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.6)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo.png" alt="Intervolt Electric Ltd." className="h-16 w-auto" />
          </div>
          <div className="mt-4 text-[11px] font-medium uppercase tracking-[0.22em] text-slate-400">Contracting Management System</div>
        </div>
        <div className="card border-white/10 p-7 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.7)]">
          <h1 className="mb-5 text-xl font-semibold text-slate-900">Sign in</h1>
          <ActionForm action={loginAction} resetOnSuccess={false} className="space-y-4">
            <input type="hidden" name="next" value={next ?? ""} />
            <label className="block">
              <span className="label">Email</span>
              <input name="email" type="email" autoComplete="username" required className="input" />
            </label>
            <label className="block">
              <span className="label">Password</span>
              <input name="password" type="password" autoComplete="current-password" required className="input" />
            </label>
            <Submit className="btn btn-primary w-full" pendingText="Signing in…">Sign in</Submit>
          </ActionForm>
        </div>
        <p className="mt-4 text-center text-xs text-slate-400">Forgot your password? Ask an administrator to reset it.</p>
      </div>
    </div>
  );
}
