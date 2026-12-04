"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { RealtimeRoom, type SignalingEnvelope } from "@/components/private/realtime-room";
import { AudioCallControls } from "@/components/private/audio-call-controls";

type Call = { id: string; caller: "A" | "B"; callee: "A" | "B"; state: string; expiresAt: string } | null;
type PresencePayload = { peer?: { participant: "A" | "B"; state: string; lastSeenAt: string | null } };

export function ConnectionPanel({ participant, peerDeviceId }: { participant: "A" | "B"; peerDeviceId: string | null }) {
  const [onlineKeys, setOnlineKeys] = useState<string[]>([]);
  const [call, setCall] = useState<Call>(null);
  const [peerState, setPeerState] = useState("offline");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const signalHandler = useRef<((signal: SignalingEnvelope) => void) | null>(null);
  const registerSignalHandler = useCallback((handler: ((signal: SignalingEnvelope) => void) | null) => { signalHandler.current = handler; }, []);
  const handleSignal = useCallback((signal: SignalingEnvelope) => { signalHandler.current?.(signal); }, []);
  const realtimePeerOnline = Boolean(peerDeviceId && onlineKeys.includes(peerDeviceId));
  const freshPeerState = peerState === "available" || peerState === "away" || peerState === "busy" ? peerState : null;
  const peerOnline = Boolean(peerDeviceId && (freshPeerState || realtimePeerOnline));
  const presenceLabel = freshPeerState === "away" ? "Online (Away)" : freshPeerState === "busy" ? "Online (Busy)" : peerOnline ? "Online" : "Offline";
  const otherParticipant = participant === "A" ? "B" : "A";

  const refresh = useCallback(async () => {
    try {
      const [callResponse, presenceResponse] = await Promise.all([fetch("/api/calls", { cache: "no-store" }), fetch("/api/presence", { cache: "no-store" })]);
      if (!callResponse.ok || !presenceResponse.ok) throw new Error("Connection status unavailable.");
      const callData = await callResponse.json() as { call: Call };
      const presence = await presenceResponse.json() as PresencePayload;
      if (callData.call) setCall(callData.call);
      const lastSeen = presence.peer?.lastSeenAt ? Date.parse(presence.peer.lastSeenAt) : Number.NaN;
      const fresh = Number.isFinite(lastSeen) && Date.now() - lastSeen <= 60_000;
      setPeerState(fresh ? presence.peer?.state ?? "offline" : "offline");
      setError("");
    } catch { setPeerState("offline"); setError("Connection status could not be refreshed."); }
  }, []);

  useEffect(() => { const initial = window.setTimeout(() => void refresh(), 0); const timer = window.setInterval(() => void refresh(), 5_000); return () => { window.clearTimeout(initial); window.clearInterval(timer); }; }, [refresh]);

  async function act(action: "initiate" | "accept" | "decline" | "cancel" | "end") {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, callId: action === "initiate" ? null : call?.id }), cache: "no-store" });
      const result = await response.json() as { call?: Call; error?: { message?: string } };
      if (!response.ok) throw new Error(result.error?.message ?? "That call action could not be completed.");
      setCall(result.call ?? null);
      window.dispatchEvent(new CustomEvent("aster:call-state-changed"));
    } catch (cause) { const message = cause instanceof Error ? cause.message : "That call action could not be completed."; setError(message); toast.error(message); }
    finally { setBusy(false); }
  }

  const isCaller = call?.caller === participant;
  const isRinging = call?.state === "ringing";
  const terminalCall = Boolean(call && ["declined", "missed", "ended", "failed"].includes(call.state));
  const description = !call ? "No active call." : call.state === "ringing" ? (isCaller ? `Calling Participant ${otherParticipant}…` : `Incoming call from Participant ${otherParticipant}.`) : call.state === "accepted" ? "Call accepted. Preparing audio…" : call.state === "connecting" ? "Preparing secure connection…" : call.state === "active" ? "Audio call connected." : `Call ${call.state}.`;

  return <section className="connection-panel">
    <div className="connection-status-head"><div><p className="eyebrow">TWO DEVICE CONNECTION</p><h2>Participant {otherParticipant}</h2><p className="private-access-copy">{presenceLabel}</p></div><RealtimeRoom onPresence={setOnlineKeys} onCallEvent={() => void refresh()} onSignal={handleSignal} /></div>
    <div className={`participant-presence ${peerOnline ? "is-online" : "is-offline"}`} role="status"><i aria-hidden="true" /> Participant {otherParticipant} is {presenceLabel}</div>
    <div className="call-state-card"><p className="eyebrow">CALL STATUS</p><h3>{description}</h3>{call && <p className="private-dashboard-note">{call.state === "ringing" ? `Request expires ${new Date(call.expiresAt).toLocaleTimeString()}.` : `Call ID ${call.id.slice(0, 8)} · ${call.state}`}</p>}</div>
    <div className="call-actions">
      {(!call || terminalCall) && <button className="button button-dark" disabled={busy} onClick={() => void act("initiate")}>{busy ? "Starting…" : `Call Participant ${otherParticipant}`}</button>}
      {call && isRinging && isCaller && <button className="button button-outline" disabled={busy} onClick={() => void act("cancel")}>Cancel request</button>}
      {call && isRinging && !isCaller && <><button className="button button-dark" disabled={busy} onClick={() => void act("accept")}>Accept call request</button><button className="button button-outline" disabled={busy} onClick={() => void act("decline")}>Decline</button></>}
      {call && !isRinging && !terminalCall && <button className="button button-outline" disabled={busy} onClick={() => void act("end")}>End call</button>}
    </div>
    {call && ["accepted", "connecting", "active"].includes(call.state) && <AudioCallControls key={call.id} callId={call.id} participant={participant} caller={call.caller} onSignal={registerSignalHandler} />}
    {error && <p role="alert" className="private-form-error">{error}</p>}
    <p className="private-dashboard-note">Microphone access starts only after the other participant accepts. Audio is peer-to-peer and is not recorded or stored.</p>
  </section>;
}
