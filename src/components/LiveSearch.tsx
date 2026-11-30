"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search } from "lucide-react";

/** Search box that updates ?q= as you type (short delay). */
export function LiveSearch({ initial, placeholder }: { initial: string; placeholder: string }) {
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState(initial);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => router.replace(q.trim() ? `${path}?q=${encodeURIComponent(q.trim())}` : path), 250);
    return () => clearTimeout(t);
  }, [q, path, router]);
  return (
    <form action={path} className="relative" onSubmit={(e) => { e.preventDefault(); router.replace(q.trim() ? `${path}?q=${encodeURIComponent(q.trim())}` : path); }}>
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
      <input name="q" value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder={placeholder} className="input h-14 w-full text-lg" style={{ paddingLeft: "3rem" }} autoComplete="off" />
    </form>
  );
}
