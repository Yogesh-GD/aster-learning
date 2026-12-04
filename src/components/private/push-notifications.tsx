"use client";
import { useEffect, useState } from "react";

function decodeKey(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}
export function ServiceWorkerRegistration() {
  useEffect(() => { if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined); }, []);
  return null;
}
export function PushNotifications() {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    queueMicrotask(() => { setSupported(ok); if (!ok) setPermission("unsupported"); else setPermission(Notification.permission); });
    if (!ok) return;
    void fetch("/api/push/subscription", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((v) => { if (v) setEnabled(v.enabled === true); }).catch(() => undefined);
  }, []);
  async function enable() {
    setBusy(true); setMessage("");
    try {
      if (!supported) throw new Error("Push notifications are not supported in this browser.");
      const granted = await Notification.requestPermission(); setPermission(granted);
      if (granted !== "granted") throw new Error("Notification permission was not granted.");
      const worker = await navigator.serviceWorker.ready;
      const keyResponse = await fetch("/api/push/vapid", { cache: "no-store" });
      if (!keyResponse.ok) throw new Error("Notifications are not configured on this service.");
      const { publicKey } = await keyResponse.json();
      const subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) });
      const saved = await fetch("/api/push/subscription", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription.toJSON()), cache: "no-store" });
      if (!saved.ok) throw new Error("This device could not be registered for notifications.");
      setEnabled(true); setMessage("Notifications are enabled for this paired device.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Notifications could not be enabled."); }
    finally { setBusy(false); }
  }
  async function disable() {
    setBusy(true); setMessage("");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      const response = await fetch("/api/push/subscription", { method: "DELETE", cache: "no-store" });
      if (!response.ok) throw new Error("Notification settings could not be updated.");
      await subscription?.unsubscribe(); setEnabled(false); setMessage("Notifications are disabled for this paired device.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Notification settings could not be updated."); }
    finally { setBusy(false); }
  }
  const ios = typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
  return <section className="call-state-card" aria-labelledby="push-title"><p className="eyebrow">DEVICE NOTIFICATIONS</p><h3 id="push-title">Incoming call alerts</h3><p className="private-dashboard-note">Browser notifications are best effort. {ios ? "On iPhone or iPad, add this site to your Home Screen and open the installed app before enabling notifications." : "Notifications depend on browser and operating-system delivery."}</p>
    {supported && <p className="private-dashboard-note">Permission: {permission} · {enabled ? "Registered" : "Not registered"}</p>}
    {!supported ? <p role="status">This browser does not support web push notifications.</p> : <button className="button button-outline" disabled={busy || (enabled && permission !== "granted")} onClick={() => void (enabled ? disable() : enable())}>{busy ? "Updating…" : enabled ? "Disable notifications" : "Enable notifications"}</button>}
    {message && <p role="status">{message}</p>}
  </section>;
}
