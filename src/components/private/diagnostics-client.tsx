"use client";
import { useEffect, useState } from "react";

export function DiagnosticsClient() {
  const [mic, setMic] = useState("Checking permission support");
  const [audio, setAudio] = useState("No audio track started");
  const [push, setPush] = useState("Checking");
  const [lastError, setLastError] = useState("None recorded in this page session");
  const [audioDiagnostics, setAudioDiagnostics] = useState({ peer: "Not active in this browser tab", ice: "Not active", track: "None", microphone: "Not selected", errorCode: "None" });
  useEffect(() => {
    let mounted = true;
    const readAudioDiagnostics = () => {
      try {
        const raw = sessionStorage.getItem("aster-audio-diagnostics");
        if (!raw) return;
        const value = JSON.parse(raw) as Partial<typeof audioDiagnostics>;
        setAudioDiagnostics((current) => ({ ...current, ...value }));
      } catch { /* Diagnostics storage is optional and untrusted. */ }
    };
    readAudioDiagnostics();
    window.addEventListener("aster:diagnostics-updated", readAudioDiagnostics);
    if (navigator.permissions?.query) void navigator.permissions.query({ name: "microphone" as PermissionName }).then((value) => { if (mounted) setMic(value.state); }).catch(() => { if (mounted) setMic("Status unavailable in this browser"); });
    else queueMicrotask(() => { if (mounted) setMic("Permission API unavailable"); });
    void fetch("/api/push/subscription", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((value) => { if (mounted) setPush(value ? value.enabled ? "Registered" : "Not registered" : "Unavailable"); }).catch(() => { if (mounted) setPush("Unavailable"); });
    const inspect = () => {
      const audioElements = [...document.querySelectorAll("audio")];
      const tracks = audioElements.flatMap((element) => (element.srcObject instanceof MediaStream ? element.srcObject.getAudioTracks() : []));
      setAudio(tracks.length ? tracks.map((track) => track.readyState + (track.enabled ? " (enabled)" : " (muted)")).join(", ") : "No audio track started");
    };
    queueMicrotask(inspect); const timer = window.setInterval(inspect, 3000);
    const errorHandler = () => setLastError("APP_ERROR");
    window.addEventListener("error", errorHandler);
    return () => { mounted = false; window.clearInterval(timer); window.removeEventListener("error", errorHandler); window.removeEventListener("aster:diagnostics-updated", readAudioDiagnostics); };
  }, []);
  return <dl className="diagnostics-list"><div><dt>Microphone permission</dt><dd>{mic}</dd></div><div><dt>Selected microphone</dt><dd>{audioDiagnostics.microphone}</dd></div><div><dt>Audio track</dt><dd>{audio !== "No audio track started" ? audio : audioDiagnostics.track}</dd></div><div><dt>Peer connection</dt><dd>{audioDiagnostics.peer}</dd></div><div><dt>ICE state</dt><dd>{audioDiagnostics.ice}</dd></div><div><dt>Push subscription</dt><dd>{push}</dd></div><div><dt>Last error code</dt><dd>{audioDiagnostics.errorCode !== "None" ? audioDiagnostics.errorCode : lastError}</dd></div></dl>;
}
