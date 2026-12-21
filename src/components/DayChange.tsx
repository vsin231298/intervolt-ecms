"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Phones keep the app open for days: when the company's calendar day changes, reload the page data so a holiday theme starts and ends on time. */
export function DayChange({ timeZone }: { timeZone: string }) {
  const router = useRouter();
  useEffect(() => {
    const day = () => new Date().toLocaleDateString("en-CA", { timeZone });
    let last = day();
    const check = () => {
      if (document.visibilityState !== "visible" || day() === last) return;
      last = day();
      router.refresh();
    };
    const id = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", check); };
  }, [router, timeZone]);
  return null;
}
