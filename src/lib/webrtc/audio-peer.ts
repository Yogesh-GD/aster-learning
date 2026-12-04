export type AudioSignalEvent = "offer" | "answer" | "ice";
export type AudioPeerState = "new" | "connecting" | "connected" | "disconnected" | "failed" | "closed";

type PeerCallbacks = {
  sendSignal: (event: AudioSignalEvent, payload: RTCSessionDescriptionInit | RTCIceCandidateInit | null) => Promise<void>;
  onRemoteStream: (stream: MediaStream | null) => void;
  onState: (state: AudioPeerState) => void;
  onError: (message: string) => void;
};

export class AudioPeer {
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream = new MediaStream();
  private pendingIce: RTCIceCandidateInit[] = [];
  private restartAttempted = false;
  private stopped = false;
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly iceServers: RTCIceServer[], private readonly role: "caller" | "callee", private readonly callbacks: PeerCallbacks) {}

  async start() {
    if (this.pc || this.stopped) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") throw new Error("This browser does not support secure audio calling.");
    const pc = new RTCPeerConnection({ iceServers: this.iceServers, iceCandidatePoolSize: 2 });
    this.pc = pc;
    pc.onicecandidate = (event) => {
      if (event.candidate) void this.callbacks.sendSignal("ice", event.candidate.toJSON()).catch(() => this.callbacks.onError("Network signaling was interrupted."));
    };
    pc.ontrack = (event) => {
      if (event.track.kind !== "audio") { event.track.stop(); return; }
      if (!this.remoteStream.getTracks().some((track) => track.id === event.track.id)) this.remoteStream.addTrack(event.track);
      this.callbacks.onRemoteStream(this.remoteStream);
    };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      this.callbacks.onState(state === "connected" ? "connected" : state === "failed" ? "failed" : state === "disconnected" ? "disconnected" : state === "closed" ? "closed" : "connecting");
      if (state === "connected" && this.recoveryTimer) { clearTimeout(this.recoveryTimer); this.recoveryTimer = null; }
      if (state === "disconnected" && this.role === "caller" && !this.recoveryTimer) this.recoveryTimer = setTimeout(() => { this.recoveryTimer = null; if (pc.connectionState === "disconnected") void this.restartIce(); }, 3_000);
      if (state === "failed" && !this.restartAttempted && this.role === "caller") void this.restartIce();
    };
    pc.oniceconnectionstatechange = () => {
      this.callbacks.onState(pc.connectionState === "connected" ? "connected" : pc.connectionState === "failed" || pc.iceConnectionState === "failed" ? "failed" : pc.connectionState === "disconnected" || pc.iceConnectionState === "disconnected" ? "disconnected" : "connecting");
      if (pc.iceConnectionState === "failed" && !this.restartAttempted && this.role === "caller") void this.restartIce();
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      if (this.stopped) { stream.getTracks().forEach((track) => track.stop()); return; }
      this.localStream = stream;
      if (this.localStream.getAudioTracks().length === 0) throw new Error("No microphone track is available.");
      const unexpectedVideo = this.localStream.getVideoTracks();
      unexpectedVideo.forEach((track) => track.stop());
      if (unexpectedVideo.length) throw new Error("A video track was unexpectedly provided.");
      for (const track of this.localStream.getAudioTracks()) {
        track.onended = () => this.callbacks.onError("The selected microphone is no longer available.");
        track.onmute = () => this.callbacks.onError("The microphone was temporarily interrupted.");
        pc.addTrack(track, this.localStream);
      }
      if (this.role === "caller") {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await this.callbacks.sendSignal("offer", { type: "offer", sdp: offer.sdp ?? "" });
      }
    } catch (error) {
      this.cleanup();
      throw error;
    }
  }

  async receive(event: AudioSignalEvent, payload: RTCSessionDescriptionInit | RTCIceCandidateInit | null) {
    const pc = this.pc;
    if (!pc || this.stopped) return;
    try {
      if (event === "offer" && this.role === "callee" && payload && "sdp" in payload && payload.type === "offer") {
        await pc.setRemoteDescription(payload as RTCSessionDescriptionInit);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.callbacks.sendSignal("answer", { type: "answer", sdp: answer.sdp ?? "" });
        for (const candidate of this.pendingIce.splice(0)) await pc.addIceCandidate(candidate);
      } else if (event === "answer" && this.role === "caller" && payload && "sdp" in payload && payload.type === "answer") {
        await pc.setRemoteDescription(payload as RTCSessionDescriptionInit);
        for (const candidate of this.pendingIce.splice(0)) await pc.addIceCandidate(candidate);
      } else if (event === "ice" && payload && "candidate" in payload) {
        if (pc.remoteDescription) await pc.addIceCandidate(payload as RTCIceCandidateInit);
        else this.pendingIce.push(payload as RTCIceCandidateInit);
      }
    } catch { this.callbacks.onError("The secure audio connection could not process a network update."); }
  }

  setMuted(muted: boolean) { for (const track of this.localStream?.getAudioTracks() ?? []) track.enabled = !muted; }
  getLocalAudioTracks() { return this.localStream?.getAudioTracks() ?? []; }
  getRemoteStream() { return this.remoteStream; }
  getPeerConnection() { return this.pc; }
  restart() { return this.restartIce(); }

  private async restartIce() {
    const pc = this.pc;
    if (!pc || this.restartAttempted || this.stopped) return;
    this.restartAttempted = true;
    try {
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      await this.callbacks.sendSignal("offer", { type: "offer", sdp: offer.sdp ?? "" });
    } catch { this.callbacks.onError("The network connection could not be restored."); }
  }

  cleanup() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    for (const track of this.localStream?.getTracks() ?? []) track.stop();
    for (const track of this.remoteStream.getTracks()) track.stop();
    this.localStream = null;
    if (this.pc) {
      this.pc.onicecandidate = null; this.pc.ontrack = null; this.pc.onconnectionstatechange = null; this.pc.oniceconnectionstatechange = null;
      this.pc.close(); this.pc = null;
    }
    this.remoteStream = new MediaStream();
    this.callbacks.onRemoteStream(null);
    this.callbacks.onState("closed");
  }
}
