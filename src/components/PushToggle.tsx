"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";

type Nav = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void>; standalone?: boolean };

/** Number on the home-screen app icon (where the phone / computer supports it). */
export function setIconBadge(n: number) {
  const nav = navigator as Nav;
  try {
    if (nav.setAppBadge) void (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge?.())?.catch(() => undefined);
    navigator.serviceWorker?.controller?.postMessage({ type: "badge", count: n });
  } catch { /* not supported */ }
}

function keyBytes(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

type State = "loading" | "unsupported" | "ios-browser" | "off" | "on" | "blocked";

async function current(): Promise<State> {
  const nav = navigator as Nav;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const installed = window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return ios && !installed ? "ios-browser" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

/** Switch notifications (and the app icon number) on or off for this phone / computer. */
export function PushToggle({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { current().then(setState).catch(() => setState("unsupported")); }, []);

  async function turnOn() {
    setBusy(true); setErr(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "blocked" : "off"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const { publicKey } = (await (await fetch("/api/push")).json()) as { publicKey: string };
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const r = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...sub.toJSON(), test: true }) });
      if (!r.ok) throw new Error("The server didn't accept this device.");
      setState("on");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't turn on notifications.");
    } finally { setBusy(false); }
  }
  async function turnOff() {
    setBusy(true); setErr(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setIconBadge(0);
      setState("off");
    } finally { setBusy(false); }
  }

  if (state === "loading") return null;
  if (compact) {
    if (state !== "off") return null;
    return (
      <button type="button" onClick={turnOn} disabled={busy} className="flex items-center gap-1.5 rounded-md bg-brand-50 px-2 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100" title="Get notifications and the unread number on the app icon">
        <BellRing className="h-4 w-4" /> <span className="hidden sm:inline">{busy ? "Turning on…" : "Turn on notifications"}</span>
      </button>
    );
  }
  return (
    <div className="card space-y-2 p-4 text-sm">
      <div className="flex items-center gap-2 font-semibold"><BellRing className="h-4 w-4" /> Notifications on this device</div>
      {state === "on" ? <p className="text-slate-600">On. You get a notification when someone messages you or something needs you, and the app icon shows how many are unread.</p>
        : state === "off" ? <p className="text-slate-600">Off. Turn them on to get a notification when someone messages you, and the unread number on the app icon.</p>
        : state === "blocked" ? <p className="text-amber-800">Notifications are blocked for this app. Allow them in your phone or browser settings for Intervolt, then come back here.</p>
        : state === "ios-browser" ? <p className="text-slate-600">On iPhone, open the app from its home-screen icon (Share → Add to Home Screen), then turn notifications on here.</p>
        : <p className="text-slate-600">This browser can't show notifications. Add the app to your home screen, or use Chrome, Edge or Safari.</p>}
      {state === "off" ? <button type="button" className="btn btn-primary" onClick={turnOn} disabled={busy}>{busy ? "Turning on…" : "Turn on notifications"}</button> : null}
      {state === "on" ? <button type="button" className="btn btn-secondary" onClick={turnOff} disabled={busy}>Turn off on this device</button> : null}
      {err ? <p className="text-red-700">{err}</p> : null}
    </div>
  );
}
