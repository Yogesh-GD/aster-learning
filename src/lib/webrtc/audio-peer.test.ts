import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioPeer } from "@/lib/webrtc/audio-peer";

class FakeMediaStream {
  private tracks: FakeTrack[] = [];
  addTrack(track: FakeTrack) { this.tracks.push(track); }
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks.filter((track) => track.kind === "audio"); }
  getVideoTracks() { return this.tracks.filter((track) => track.kind === "video"); }
}
class FakeTrack {
  kind = "audio";
  enabled = true;
  stopped = false;
  stop() { this.stopped = true; }
  toJSON() { return { candidate: "candidate:1" }; }
}
class FakePeerConnection {
  connectionState = "new";
  iceConnectionState = "new";
  remoteDescription: RTCSessionDescriptionInit | null = null;
  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  ontrack: ((event: RTCTrackEvent) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  close = vi.fn(() => { this.connectionState = "closed"; this.onconnectionstatechange?.(); });
  addTrack = vi.fn();
  addIceCandidate = vi.fn(async () => undefined);
  setLocalDescription = vi.fn(async () => undefined);
  setRemoteDescription = vi.fn(async (description: RTCSessionDescriptionInit) => { this.remoteDescription = description; });
  createOffer = vi.fn(async () => ({ type: "offer" as const, sdp: "v=0\r\n" }));
  createAnswer = vi.fn(async () => ({ type: "answer" as const, sdp: "v=0\r\n" }));
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup(mediaStream: FakeMediaStream, peerConnection: FakePeerConnection) {
  vi.stubGlobal("MediaStream", FakeMediaStream);
  vi.stubGlobal("RTCPeerConnection", class { constructor() { return peerConnection as unknown as RTCPeerConnection; } });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => mediaStream) } });
  const sendSignal = vi.fn(async () => undefined);
  const onState = vi.fn();
  const onError = vi.fn();
  const peer = new AudioPeer([{ urls: "stun:unit.test" }], "caller", { sendSignal, onRemoteStream: vi.fn(), onState, onError });
  return { peer, sendSignal, onState, onError };
}

describe("AudioPeer", () => {
  it("requests audio only, creates an offer, and releases microphone and peer resources on cleanup", async () => {
    const track = new FakeTrack();
    const stream = new FakeMediaStream(); stream.addTrack(track);
    const pc = new FakePeerConnection();
    const { peer, sendSignal } = setup(stream, pc);
    await peer.start();
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    expect(sendSignal).toHaveBeenCalledWith("offer", { type: "offer", sdp: "v=0\r\n" });
    peer.cleanup();
    expect(track.stopped).toBe(true);
    expect(pc.close).toHaveBeenCalledOnce();
  });

  it("queues ICE candidates that arrive before the remote description", async () => {
    const stream = new FakeMediaStream(); stream.addTrack(new FakeTrack());
    const pc = new FakePeerConnection();
    const { peer } = setup(stream, pc);
    await peer.start();
    await peer.receive("ice", { candidate: "candidate:early" });
    expect(pc.addIceCandidate).not.toHaveBeenCalled();
    await peer.receive("answer", { type: "answer", sdp: "v=0\r\n" });
    expect(pc.addIceCandidate).toHaveBeenCalledWith({ candidate: "candidate:early" });
    peer.cleanup();
  });

  it("stops tracks when the microphone request is denied", async () => {
    const pc = new FakePeerConnection();
    vi.stubGlobal("MediaStream", FakeMediaStream);
    vi.stubGlobal("RTCPeerConnection", class { constructor() { return pc as unknown as RTCPeerConnection; } });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => { throw Object.assign(new Error("denied"), { name: "NotAllowedError" }); }) } });
    const peer = new AudioPeer([], "caller", { sendSignal: vi.fn(async () => undefined), onRemoteStream: vi.fn(), onState: vi.fn(), onError: vi.fn() });
    await expect(peer.start()).rejects.toMatchObject({ name: "NotAllowedError" });
    expect(pc.close).toHaveBeenCalledOnce();
  });
});
