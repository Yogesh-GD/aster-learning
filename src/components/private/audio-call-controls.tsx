"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AudioPeerState } from "@/lib/webrtc/audio-peer";
import { AudioPeer, type AudioSignalEvent } from "@/lib/webrtc/audio-peer";
import type { SignalingEnvelope } from "@/components/private/realtime-room";

type WakeHandle = { release: () => Promise<void> };
type WakeNavigator = Navigator & { wakeLock?: { request: (kind: "screen") => Promise<WakeHandle> } };
type SinkMediaElement = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
type Props = { callId: string; participant: "A" | "B"; caller: "A" | "B"; onSignal: (handler: ((signal: SignalingEnvelope) => void) | null) => void };

export function AudioCallControls({ callId, participant, caller, onSignal }: Props) {
  const peerRef = useRef<AudioPeer | null>(null);
  const audioRef = useRef<SinkMediaElement | null>(null);
  const selectedOutputRef = useRef("");
  const wakeRef = useRef<WakeHandle | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const postedState = useRef(new Set<string>());
  const [peerState, setPeerState] = useState<AudioPeerState>("new");
  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [measuredQuality, setMeasuredQuality] = useState("Checking");
  const [error, setError] = useState("");
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedOutput, setSelectedOutput] = useState("");
  const [permission, setPermission] = useState("Unknown");
  const [diagnostics, setDiagnostics] = useState({ ice: "new", peer: "new", track: "none", microphone: "Unknown", outputSupported: false });
  const role = caller === participant ? "caller" : "callee";

  useEffect(() => {
    const snapshot = { peer: peerState, ice: diagnostics.ice, track: diagnostics.track, microphone: diagnostics.microphone, errorCode: error ? error.toLowerCase().includes("microphone") ? "AUDIO_PERMISSION_DENIED" : "WEBRTC_FAILED" : "None", updatedAt: new Date().toISOString() };
    try { sessionStorage.setItem("aster-audio-diagnostics", JSON.stringify(snapshot)); } catch { /* Storage is optional. */ }
    window.dispatchEvent(new CustomEvent("aster:diagnostics-updated", { detail: snapshot }));
  }, [peerState, diagnostics, error]);

  const sendSignal = useCallback(async (event: AudioSignalEvent, payload: RTCSessionDescriptionInit | RTCIceCandidateInit | null) => {
    const ticketResponse = await fetch("/api/calls/signaling-ticket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId, event, payload }), cache: "no-store" });
    const ticketBody = await ticketResponse.json() as { ticket?: string; error?: { message?: string } };
    if (!ticketResponse.ok || !ticketBody.ticket) throw new Error(ticketBody.error?.message ?? "Signaling could not be authorized.");
    window.dispatchEvent(new CustomEvent("aster:webrtc-signal", { detail: { callId, event, payload, ticket: ticketBody.ticket } satisfies SignalingEnvelope }));
  }, [callId]);

  const updateCall = useCallback(async (action: "connecting" | "active" | "failed") => {
    if (postedState.current.has(action)) return;
    postedState.current.add(action);
    const response = await fetch("/api/calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, callId }), cache: "no-store" });
    if (!response.ok && action !== "connecting") postedState.current.delete(action);
    window.dispatchEvent(new CustomEvent("aster:call-state-changed"));
  }, [callId]);

  const refreshDevices = useCallback(async () => {
    const media = navigator.mediaDevices;
    if (!media || typeof media.enumerateDevices !== "function") return;
    setDiagnostics((current) => ({ ...current, outputSupported: typeof audioRef.current?.setSinkId === "function" }));
    try {
      const devices = await media.enumerateDevices();
      setMicrophones(devices.filter((device) => device.kind === "audioinput"));
      const availableOutputs = devices.filter((device) => device.kind === "audiooutput");
      setOutputs(availableOutputs);
      if (selectedOutputRef.current && !availableOutputs.some((device) => device.deviceId === selectedOutputRef.current)) {
        selectedOutputRef.current = "";
        setSelectedOutput("");
        if (audioRef.current?.setSinkId) await audioRef.current.setSinkId("").catch(() => undefined);
      }
    } catch { /* Device labels may be restricted until permission is granted. */ }
  }, []);

  const receiveSignal = useCallback(async (signal: SignalingEnvelope) => {
    if (signal.callId !== callId || !peerRef.current) return;
    try {
      const response = await fetch("/api/calls/signaling-verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(signal), cache: "no-store" });
      const verified = await response.json() as { senderParticipant?: string; payload?: RTCSessionDescriptionInit | RTCIceCandidateInit | null };
      if (!response.ok || verified.senderParticipant !== (participant === "A" ? "B" : "A")) return;
      await peerRef.current.receive(signal.event, verified.payload ?? null);
    } catch { setError("Secure signaling could not be verified. Reconnecting…"); }
  }, [callId, participant]);

  useEffect(() => {
    onSignal(receiveSignal);
    const audioElement = audioRef.current;
    let cancelled = false;
    async function start() {
      try {
        const response = await fetch("/api/calls/ice-config", { cache: "no-store" });
        const config = await response.json() as { iceServers?: RTCIceServer[]; error?: { message?: string } };
        if (!response.ok || !config.iceServers) throw new Error(config.error?.message ?? "Audio connection settings are unavailable.");
        if (cancelled) return;
        const peer = new AudioPeer(config.iceServers, role, {
          sendSignal,
          onRemoteStream: (stream) => { if (audioRef.current) { audioRef.current.srcObject = stream; void audioRef.current.play().catch(() => setError("Tap the audio control to enable playback.")); } },
          onState: (next) => {
            setPeerState(next);
            const connection = peerRef.current?.getPeerConnection();
            if (connection) setDiagnostics((current) => ({ ...current, ice: connection.iceConnectionState, peer: connection.connectionState, track: peerRef.current?.getLocalAudioTracks().map((track) => track.enabled ? "on" : "muted").join(", ") || "none" }));
            if (next === "connecting" && role === "caller") void updateCall("connecting");
            if (next === "connected") { startedAtRef.current ??= Date.now(); if (role === "caller") void updateCall("active"); void refreshDevices(); }
            if (next === "failed") { setError("The network connection failed. You can end this call and try again."); void updateCall("failed"); }
          },
          onError: (message) => { setError(message); peerRef.current?.cleanup(); void updateCall("failed"); },
        });
        peerRef.current = peer;
        await peer.start();
        if (cancelled) return;
        setStarted(true);
        setPermission("Granted");
        setDiagnostics((current) => ({ ...current, track: peer.getLocalAudioTracks().map((track) => track.enabled ? "on" : "muted").join(", ") || "none", microphone: peer.getLocalAudioTracks()[0]?.label || "Browser default" }));
        void refreshDevices();
      } catch (cause) {
        if (cancelled) return;
        const name = cause instanceof Error ? cause.name : "";
        const message = name === "NotAllowedError" || name === "PermissionDeniedError" ? "Microphone permission was denied. Allow microphone access and rejoin the call." : cause instanceof Error ? cause.message : "Audio could not start.";
        setPermission(name === "NotAllowedError" || name === "PermissionDeniedError" ? "Denied" : "Unavailable");
        setError(message);
        void fetch("/api/calls/client-event", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event: name === "NotAllowedError" || name === "PermissionDeniedError" ? "AUDIO_PERMISSION_DENIED" : "WEBRTC_FAILED" }), keepalive: true });
        void updateCall("failed");
      }
    }
    void start();
    const permissionQuery = navigator.permissions?.query?.({ name: "microphone" as PermissionName });
    void permissionQuery?.then((result) => { setPermission(result.state === "granted" ? "Granted" : result.state === "denied" ? "Denied" : "Prompt required"); }).catch(() => undefined);
    const media = navigator.mediaDevices;
    const onDeviceChange = () => void refreshDevices();
    media?.addEventListener?.("devicechange", onDeviceChange);
    const onOffline = () => setError("Network connection lost. Trying to reconnect…");
    const onOnline = () => { setError(""); if (role === "caller") void peerRef.current?.restart(); };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      onSignal(null);
      media?.removeEventListener?.("devicechange", onDeviceChange);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      void wakeRef.current?.release(); wakeRef.current = null;
      peerRef.current?.cleanup(); peerRef.current = null;
      try { sessionStorage.setItem("aster-audio-diagnostics", JSON.stringify({ peer: "ended", ice: "closed", track: "stopped", microphone: "released", errorCode: "None", updatedAt: new Date().toISOString() })); } catch { /* Storage is optional. */ }
      setStarted(false);
      if (audioElement) audioElement.srcObject = null;
    };
  // The peer is intentionally created once per accepted call; later DB state refreshes must not restart media.
  }, [callId, role, participant, onSignal, receiveSignal, sendSignal, updateCall, refreshDevices]);

  useEffect(() => {
    const wake = navigator as WakeNavigator;
    const requestWakeLock = async () => {
      if (peerState !== "connected" || document.visibilityState !== "visible" || !wake.wakeLock || wakeRef.current) return;
      try { wakeRef.current = await wake.wakeLock.request("screen"); } catch { /* Wake Lock is best effort and browser controlled. */ }
    };
    const visibility = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
      else { void wakeRef.current?.release(); wakeRef.current = null; }
    };
    void requestWakeLock();
    document.addEventListener("visibilitychange", visibility);
    return () => { document.removeEventListener("visibilitychange", visibility); void wakeRef.current?.release(); wakeRef.current = null; };
  }, [peerState]);

  useEffect(() => {
    if (peerState !== "connected") return;
    const timer = window.setInterval(() => { if (startedAtRef.current) setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1_000)); }, 1_000);
    return () => window.clearInterval(timer);
  }, [peerState]);

  useEffect(() => {
    if (peerState !== "connected") return;
    let active = true;
    const sample = async () => {
      const connection = peerRef.current?.getPeerConnection();
      if (!connection) return;
      try {
        const stats = await connection.getStats();
        let received = 0; let lost = 0; let rtt = 0;
        stats.forEach((report) => {
          if (report.type === "inbound-rtp" && (report.kind === "audio" || report.mediaType === "audio")) { received += report.packetsReceived ?? 0; lost += Math.max(0, report.packetsLost ?? 0); }
          if (report.type === "candidate-pair" && report.state === "succeeded" && (report.selected || report.nominated)) rtt = report.currentRoundTripTime ?? 0;
        });
        const loss = received + lost ? lost / (received + lost) : 0;
        const next = loss >= .1 || rtt >= .5 ? "Poor" : loss >= .03 || rtt >= .25 ? "Fair" : "Good";
        if (active) setMeasuredQuality(next);
      } catch { if (active) setMeasuredQuality("Unknown"); }
    };
    void sample();
    const timer = window.setInterval(() => void sample(), 5_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [peerState]);

  async function selectOutput(id: string) {
    selectedOutputRef.current = id;
    setSelectedOutput(id);
    if (!audioRef.current?.setSinkId) return;
    try { await audioRef.current.setSinkId(id); } catch { setError("That audio output is unavailable. Using the browser’s default output."); selectedOutputRef.current = ""; setSelectedOutput(""); }
  }

  function toggleMute() {
    const next = !muted;
    peerRef.current?.setMuted(next);
    setMuted(next);
    setDiagnostics((current) => ({ ...current, track: next ? "muted" : "on" }));
  }

  const duration = `${Math.floor(elapsed / 60).toString().padStart(2, "0")}:${(elapsed % 60).toString().padStart(2, "0")}`;
  const quality = peerState === "connected" ? measuredQuality : peerState === "disconnected" ? "Reconnecting" : peerState === "failed" ? "Unavailable" : "Checking";
  return <section className="audio-call-card" aria-label="Audio call controls">
    <audio ref={audioRef} autoPlay playsInline aria-label="Remote participant audio" />
    <div className="audio-call-heading"><strong>{peerState === "connected" ? duration : peerState === "failed" ? "Connection failed" : "Connecting audio…"}</strong><span>Connection: {peerState} · Quality: {quality}</span></div>
    <div className="call-actions"><button type="button" className="button button-outline" onClick={toggleMute} disabled={!started}>{muted ? "Unmute microphone" : "Mute microphone"}</button></div>
    {outputs.length > 1 && diagnostics.outputSupported && <label className="form-field audio-output"><span>Audio output</span><select value={selectedOutput} onChange={(event) => void selectOutput(event.target.value)}><option value="">System default</option>{outputs.map((device, index) => <option value={device.deviceId} key={device.deviceId}>{device.label || `Output ${index + 1}`}</option>)}</select></label>}
    {error && <p className="private-form-error" role="alert">{error}</p>}
    <p className="audio-diagnostics">Microphone: {diagnostics.microphone} · Permission: {permission} · {microphones.length ? `${microphones.length} input device(s)` : "No inputs detected"} · ICE: {diagnostics.ice} · Peer: {diagnostics.peer} · Track: {diagnostics.track}</p>
    <p className="private-dashboard-note">Wake Lock and browser audio routing depend on device support. They do not guarantee calling while the screen is locked or the browser is suspended.</p>
  </section>;
}
