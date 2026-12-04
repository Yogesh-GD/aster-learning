"use client";

import { useEffect, useRef, useState } from "react";

type LinkState = "connecting" | "subscribed" | "connected" | "disconnected" | "error" | "presence-error";
type PresenceRecord = { id: string; participant: "A" | "B" };
export type SignalingEnvelope = { callId: string; event: "offer" | "answer" | "ice"; payload: RTCSessionDescriptionInit | RTCIceCandidateInit | null; ticket: string };

export function RealtimeRoom({ onPresence, onCallEvent, onSignal }: { onPresence: (keys: string[]) => void; onCallEvent: () => void; onSignal: (envelope: SignalingEnvelope) => void }) {
  const [state, setState] = useState<LinkState>("connecting");
  const callbacks = useRef({ onPresence, onCallEvent, onSignal });
  useEffect(() => { callbacks.current = { onPresence, onCallEvent, onSignal }; }, [onPresence, onCallEvent, onSignal]);
  useEffect(() => {
    let closed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer = 0;
    let heartbeatTimer = 0;
    let presenceTimer = 0;
    let tokenTimer = 0;
    let retry = 0;
    let ref = 1;
    let joinRef = "1";
    let deviceId = "";
    let roster: PresenceRecord[] = [];
    let onlineKeys = new Set<string>();
    const topic = "realtime:aster:participants";

    let presenceTrackRef: string | null = null;
    const send = (event: string, payload: Record<string, unknown>, messageRef = String(ref++), messageTopic = topic): string | null => {
      if (socket?.readyState !== WebSocket.OPEN) return null;
      socket.send(JSON.stringify({ topic: messageTopic, event, payload, ref: messageRef, join_ref: joinRef }));
      return messageRef;
    };
    const logPresenceDiagnostic = (event: "PRESENCE_TRACKED" | "PRESENCE_TRACK_FAILED", errorCode?: string) => {
      const record = { timestamp: new Date().toISOString(), severity: event === "PRESENCE_TRACKED" ? "info" : "warn", category: "presence", event, stage: "realtime-client", ...(errorCode ? { errorCode } : {}), environment: process.env.NODE_ENV ?? "unknown" };
      (event === "PRESENCE_TRACKED" ? console.info : console.warn)(JSON.stringify(record));
    };
    const reportPresence = (keys: string[]) => callbacks.current.onPresence(keys);
    const connect = async () => {
      if (closed) return;
      setState(retry ? "connecting" : "connecting");
      try {
        const response = await fetch("/api/realtime/token", { cache: "no-store" });
        const auth = await response.json() as { token?: string; url?: string; apiKey?: string; deviceId?: string; roster?: PresenceRecord[] };
        if (!response.ok || !auth.token || !auth.url || !auth.apiKey || !auth.deviceId) throw new Error("Realtime authorization unavailable");
        deviceId = auth.deviceId;
        roster = auth.roster ?? [];
        const socketUrl = new URL(auth.url.replace(/^http/, "ws"));
        socketUrl.pathname = `${socketUrl.pathname.replace(/\/$/, "")}/realtime/v1/websocket`;
        socketUrl.searchParams.set("apikey", auth.apiKey);
        socketUrl.searchParams.set("vsn", "1.0.0");
        socket = new WebSocket(socketUrl);
        socket.onopen = () => {
          retry = 0;
          joinRef = String(ref++);
          send("phx_join", { access_token: auth.token, config: { private: true, broadcast: { ack: true, self: false }, presence: { enabled: true, key: deviceId } } }, joinRef);
          heartbeatTimer = window.setInterval(() => send("heartbeat", {}, String(ref++), "phoenix"), 20_000);
          presenceTimer = window.setInterval(() => void fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state: document.visibilityState === "visible" ? "available" : "away" }), keepalive: true }), 30_000);
          tokenTimer = window.setInterval(() => void refreshToken(), 30_000);
        };
        socket.onmessage = (message) => {
          try {
            const event = JSON.parse(String(message.data)) as { event?: string; ref?: string; payload?: Record<string, unknown> };
            if (event.event === "phx_reply" && event.ref === joinRef && (event.payload?.status === "ok" || event.payload?.status === "error")) {
              if (event.payload.status === "ok") {
                setState("subscribed");
                retry = 0;
                presenceTrackRef = send("presence", { type: "presence", event: "track", payload: { last_seen_at: new Date().toISOString() } });
                if (!presenceTrackRef) {
                  setState("presence-error");
                  logPresenceDiagnostic("PRESENCE_TRACK_FAILED", "REALTIME_PRESENCE_TRACK_NOT_SENT");
                }
                void fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state: document.visibilityState === "visible" ? "available" : "away" }), keepalive: true });
              } else setState("error");
            }
            if (event.event === "phx_reply" && presenceTrackRef && event.ref === presenceTrackRef && (event.payload?.status === "ok" || event.payload?.status === "error")) {
              presenceTrackRef = null;
              if (event.payload.status === "ok") {
                setState("connected");
                logPresenceDiagnostic("PRESENCE_TRACKED");
                void fetch("/api/realtime/connected", { method: "POST", keepalive: true });
              } else {
                setState("presence-error");
                logPresenceDiagnostic("PRESENCE_TRACK_FAILED", "REALTIME_PRESENCE_TRACK_REJECTED");
              }
            }
            if (event.event === "presence_state" && event.payload && typeof event.payload === "object") {
              const payloadState = (event.payload.state && typeof event.payload.state === "object" ? event.payload.state : event.payload) as Record<string, unknown>;
              onlineKeys = new Set(Object.keys(payloadState).filter((key) => roster.some((device) => device.id === key)));
              reportPresence([...onlineKeys]);
            }
            if (event.event === "presence_diff" && event.payload) {
              const joins = event.payload.joins && typeof event.payload.joins === "object" ? Object.keys(event.payload.joins as Record<string, unknown>) : [];
              const leaves = event.payload.leaves && typeof event.payload.leaves === "object" ? Object.keys(event.payload.leaves as Record<string, unknown>) : [];
              for (const key of joins) if (roster.some((device) => device.id === key)) onlineKeys.add(key);
              for (const key of leaves) onlineKeys.delete(key);
              reportPresence([...onlineKeys]);
            }
            if (event.event === "broadcast" && event.payload?.event === "call-state-changed") callbacks.current.onCallEvent();
            if (event.event === "broadcast" && event.payload?.event === "webrtc-signal") {
              const envelope = event.payload.payload as SignalingEnvelope | undefined;
              if (envelope && typeof envelope.callId === "string" && typeof envelope.ticket === "string" && ["offer", "answer", "ice"].includes(envelope.event)) callbacks.current.onSignal(envelope);
            }
            if (event.event === "phx_error" || event.event === "phx_close") { socket?.close(4000, "Realtime channel disconnected"); return; }
          } catch { /* Ignore malformed frames; the server-backed call endpoint remains authoritative. */ }
        };
        socket.onerror = () => { setState("error"); };
        socket.onclose = () => {
          window.clearInterval(heartbeatTimer); window.clearInterval(tokenTimer); window.clearInterval(presenceTimer);
          presenceTrackRef = null;
          reportPresence([]);
          if (closed) return;
          setState("disconnected");
          void fetch("/api/realtime/disconnected", { method: "POST", keepalive: true });
          const delays = [1_000, 2_000, 5_000, 10_000];
          reconnectTimer = window.setTimeout(() => { retry += 1; void connect(); }, delays[Math.min(retry, delays.length - 1)]);
        };
      } catch {
        setState("error");
        if (!closed) {
          const delays = [1_000, 2_000, 5_000, 10_000];
          reconnectTimer = window.setTimeout(() => { retry += 1; void connect(); }, delays[Math.min(retry, delays.length - 1)]);
        }
      }
    };

    async function refreshToken() {
      try {
        const response = await fetch("/api/realtime/token", { cache: "no-store" });
        const result = await response.json() as { token?: string };
        if (response.ok && result.token) send("access_token", { access_token: result.token });
        else socket?.close(4001, "Authorization expired");
      } catch { socket?.close(4001, "Authorization unavailable"); }
    }

    void connect();
    const visibility = () => {
      const next = document.visibilityState === "visible" ? "available" : "away";
      void fetch("/api/presence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state: next }), keepalive: true });
    };
    const callStateChanged = () => send("broadcast", { type: "broadcast", event: "call-state-changed", payload: { updatedAt: new Date().toISOString() } });
    const signaling = (event: Event) => {
      const detail = (event as CustomEvent<SignalingEnvelope>).detail;
      if (detail && typeof detail.callId === "string" && typeof detail.ticket === "string") send("broadcast", { type: "broadcast", event: "webrtc-signal", payload: detail as unknown as Record<string, unknown> });
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("aster:call-state-changed", callStateChanged);
    window.addEventListener("aster:webrtc-signal", signaling);
    return () => {
      closed = true;
      window.clearTimeout(reconnectTimer); window.clearInterval(heartbeatTimer); window.clearInterval(tokenTimer); window.clearInterval(presenceTimer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("aster:call-state-changed", callStateChanged);
      window.removeEventListener("aster:webrtc-signal", signaling);
      if (socket?.readyState === WebSocket.OPEN) send("phx_leave", {});
      socket?.close(1000, "Component unmounted");
      reportPresence([]);
    };
  }, []);
  const indicatorClass = state === "presence-error" ? "error" : state;
  const indicatorLabel = state === "connected" ? "Live" : state === "subscribed" ? "Channel ready · checking presence" : state === "presence-error" ? "Presence unavailable" : state === "connecting" ? "Connecting" : state === "error" ? "Connection unavailable" : "Reconnecting";
  return <span className={`realtime-indicator realtime-${indicatorClass}`} aria-label={`Realtime ${indicatorLabel}`}><i aria-hidden="true" />{indicatorLabel}</span>;
}
