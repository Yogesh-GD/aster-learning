/* Phase 8: intentionally no cache storage; private responses are never cached. */
self.addEventListener("install", (event) => { event.waitUntil(self.skipWaiting()); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    try {
      const keyResponse = await fetch("/api/push/vapid", { credentials: "include", cache: "no-store" });
      if (!keyResponse.ok) return;
      const { publicKey } = await keyResponse.json();
      const normalized = publicKey.replace(/-/g, "+").replace(/_/g, "/");
      const raw = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
      const applicationServerKey = Uint8Array.from(raw, (char) => char.charCodeAt(0));
      const subscription = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      await fetch("/api/push/subscription", { method: "POST", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription.toJSON()) });
    } catch { /* Subscription refresh is best effort; the UI can re-enable it. */ }
  })());
});
self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let payload;
    try { payload = event.data ? event.data.json() : null; } catch { return; }
    if (!payload || payload.type !== "incoming-call" || typeof payload.callId !== "string") return;
    let valid = false;
    try {
      const response = await fetch(`/api/push/validate?callId=${encodeURIComponent(payload.callId)}`, { method: "GET", credentials: "include", cache: "no-store" });
      if (response.ok) { const result = await response.json(); valid = result.valid === true; }
    } catch { return; }
    if (!valid) return;
    const openWindows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (openWindows.some((client) => new URL(client.url).origin === self.location.origin && client.visibilityState === "visible")) return;
    await self.registration.showNotification("Incoming call", { body: "Your paired participant is calling.", icon: "/icon-192.png", badge: "/icon-192.png", tag: "aster-incoming-call", renotify: false, data: { path: "/inquiry/connection" } });
  })());
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL("/inquiry/connection", self.location.origin).href;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      if ("navigate" in client) await client.navigate(target);
      return client.focus();
    }
    return self.clients.openWindow(target);
  })());
});
