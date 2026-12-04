"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

type PairStatus = { paired: boolean; participant: "A" | "B" | null; slots: { participant: "A" | "B"; paired: boolean }[]; pairingRequest: { state: string; expiresAt: string } | null };

export function PairingForm() {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [status, setStatus] = useState<PairStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!requestId) return;
    let stopped = false;
    const refresh = async () => {
      try {
        const response = await fetch(`/api/pairing/status?requestId=${encodeURIComponent(requestId)}`, { cache: "no-store" });
        const result = await response.json() as PairStatus;
        if (!stopped && response.ok) {
          setStatus(result);
          if (result.paired) router.refresh();
          if (result.pairingRequest?.state === "expired") setError("This request expired. Start pairing again.");
        }
      } catch { /* A later poll will recover from a temporary network interruption. */ }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3_000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [requestId, router]);

  async function start() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/pairing/init", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: label.trim() || "This device" }), cache: "no-store" });
      const body = await response.json() as { requestId?: string; error?: { message?: string } };
      if (!response.ok || !body.requestId) throw new Error(body.error?.message ?? "Pairing could not start.");
      setRequestId(body.requestId);
      toast.success("Pairing request started.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Pairing could not start."); }
    finally { setBusy(false); }
  }

  async function confirm() {
    if (!requestId) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/pairing/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId }), cache: "no-store" });
      const body = await response.json() as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Pairing could not be confirmed.");
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Pairing could not be confirmed."); }
    finally { setBusy(false); }
  }

  async function cancel() {
    if (!requestId) return;
    setBusy(true);
    try {
      const response = await fetch("/api/pairing/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId }), cache: "no-store" });
      if (!response.ok) throw new Error("The pairing request could not be cancelled.");
      setRequestId(null); setStatus(null); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The pairing request could not be cancelled."); }
    finally { setBusy(false); }
  }

  const firstPair = status && !status.slots.some((slot) => slot.participant === "A" && slot.paired);
  return <section className="pairing-panel" aria-labelledby="pairing-title">
    <p className="eyebrow">DEVICE SECURITY</p>
    <h2 id="pairing-title">Pair this device</h2>
    <p className="private-access-copy">Only two devices can be active. The first confirmed device becomes Participant A. Participant A must approve the second device.</p>
    {!requestId ? <>
      <label className="form-field"><span>Device name</span><input maxLength={80} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="For example, My phone" /></label>
      <button className="button button-dark pairing-action" type="button" onClick={() => void start()} disabled={busy}>{busy ? "Starting…" : "Start pairing"}</button>
    </> : <>
      <div className="pairing-state" role="status">
        {status?.paired ? `Paired as Participant ${status.participant}.` : firstPair ? "Review and confirm this first device." : "Waiting for Participant A to approve this device."}
      </div>
      {firstPair && status?.pairingRequest?.state === "pending" && <button className="button button-dark pairing-action" type="button" onClick={() => void confirm()} disabled={busy}>{busy ? "Confirming…" : "Confirm this device"}</button>}
      <button className="button button-outline pairing-action" type="button" onClick={() => void cancel()} disabled={busy}>Cancel request</button>
    </>}
    {error && <p role="alert" className="private-form-error">{error}</p>}
    <p className="private-dashboard-note">The device credential is stored in an HttpOnly cookie and is never displayed.</p>
  </section>;
}
