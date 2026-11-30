"use client";

import { useEffect } from "react";

/** While the app is open and visible, tell the server once a minute (for "Online"). */
export function Heartbeat() {
  useEffect(() => {
    const beat = () => { if (document.visibilityState === "visible") fetch("/api/heartbeat", { method: "POST" }).catch(() => undefined); };
    const id = setInterval(beat, 60_000);
    document.addEventListener("visibilitychange", beat);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", beat); };
  }, []);
  return null;
}
