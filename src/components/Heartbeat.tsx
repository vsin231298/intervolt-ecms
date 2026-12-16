"use client";

import { useEffect } from "react";
import { setIconBadge } from "@/components/PushToggle";

/**
 * While the app is open and visible, tell the server once a minute (for "Online"),
 * and keep the number on the home-screen app icon in step with the bell.
 */
export function Heartbeat({ unread }: { unread: number }) {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  useEffect(() => { setIconBadge(unread); }, [unread]);
  useEffect(() => {
    const beat = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/heartbeat", { method: "POST" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { badge?: number } | null) => { if (d && typeof d.badge === "number") setIconBadge(d.badge); })
        .catch(() => undefined);
    };
    const id = setInterval(beat, 60_000);
    document.addEventListener("visibilitychange", beat);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", beat); };
  }, []);
  return null;
}
