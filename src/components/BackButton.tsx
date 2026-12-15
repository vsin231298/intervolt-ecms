"use client";

import { ArrowLeft } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

/** Back to the previous page in the app (or the home page if this tab opened here). */
export function BackButton({ home }: { home: string }) {
  const router = useRouter();
  const path = usePathname();
  if (path === home) return null;
  return (
    <button
      type="button"
      onClick={() => (window.history.length > 1 ? router.back() : router.push(home))}
      className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
      aria-label="Back"
    >
      <ArrowLeft className="h-5 w-5" /> <span className="hidden sm:inline">Back</span>
    </button>
  );
}
