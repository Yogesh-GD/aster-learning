"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

type Device = { id: string; participant: "A" | "B"; label: string; createdAt: string; lastSeenAt: string; revokedAt: string | null };
type PairRequest = { id: string; label: string; createdAt: string; expiresAt: string };

export function DeviceManager({ participant, currentDeviceId }: { participant: "A" | "B"; currentDeviceId: string }) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [requests, setRequests] = useState<PairRequest[]>([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [deviceResponse, requestResponse] = await Promise.all([
        fetch("/api/devices", { cache: "no-store" }),
        participant === "A" ? fetch("/api/pairing/requests", { cache: "no-store" }) : Promise.resolve(null),
      ]);
      if (!deviceResponse.ok) throw new Error("Device information is temporarily unavailable.");
      const deviceBody = await deviceResponse.json() as { devices: Device[] };
      setDevices(deviceBody.devices);
      if (requestResponse) {
        const requestBody = await requestResponse.json() as { requests?: PairRequest[] };
        if (requestResponse.ok) setRequests(requestBody.requests ?? []);
      }
      setError("");
    } catch { setError("Could not refresh device status. Try again shortly."); }
  }, [participant]);

  useEffect(() => { const initial = window.setTimeout(() => void refresh(), 0); const timer = window.setInterval(() => void refresh(), 10_000); return () => { window.clearTimeout(initial); window.clearInterval(timer); }; }, [refresh]);

  async function approve(requestId: string) {
    setBusyId(requestId);
    try {
      const response = await fetch("/api/pairing/requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId }), cache: "no-store" });
      const body = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "The device could not be approved.");
      toast.success("Participant B device approved.");
      await refresh();
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "The device could not be approved."); }
    finally { setBusyId(""); }
  }

  async function revoke(device: Device) {
    if (!window.confirm(`Revoke ${device.label} as Participant ${device.participant}? It will immediately lose access.`)) return;
    setBusyId(device.id);
    try {
      const response = await fetch("/api/devices", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: device.id }), cache: "no-store" });
      const body = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Device revocation could not be completed.");
      toast.success("Device access revoked.");
      await refresh();
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Device revocation could not be completed."); }
    finally { setBusyId(""); }
  }

  const active = devices.filter((device) => !device.revokedAt);
  return <div className="device-manager">
    <section className="device-section"><h2>Paired devices</h2><p>Participant identities stay with their slots. Revoked devices must be approved again before they can reconnect.</p>
      <ul className="device-list">{devices.map((device) => <li key={device.id} className={device.revokedAt ? "device-row device-revoked" : "device-row"}>
        <div><strong>Participant {device.participant}{device.id === currentDeviceId ? " · This device" : ""}</strong><span>{device.label} · Last seen {new Date(device.lastSeenAt).toLocaleString()}</span>{device.revokedAt && <span>Revoked {new Date(device.revokedAt).toLocaleString()}</span>}</div>
        {!device.revokedAt && <button type="button" className="button button-outline" onClick={() => void revoke(device)} disabled={Boolean(busyId)}>{busyId === device.id ? "Revoking…" : "Revoke"}</button>}
      </li>)}</ul>
      {active.length === 0 && <p>No active devices are paired.</p>}
    </section>
    {participant === "A" && <section className="device-section"><h2>Requests to join</h2><p>Approve a second device to grant it Participant B access.</p>
      {requests.length ? <ul className="device-list">{requests.map((item) => <li className="device-row" key={item.id}><div><strong>{item.label}</strong><span>Expires {new Date(item.expiresAt).toLocaleTimeString()}</span></div><button type="button" className="button button-dark" disabled={Boolean(busyId)} onClick={() => void approve(item.id)}>{busyId === item.id ? "Approving…" : "Approve as Participant B"}</button></li>)}</ul> : <p>No pending requests.</p>}
    </section>}
    {error && <p role="alert" className="private-form-error">{error}</p>}
  </div>;
}
