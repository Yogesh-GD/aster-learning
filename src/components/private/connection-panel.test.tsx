// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConnectionPanel } from "./connection-panel";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/components/private/realtime-room", () => ({ RealtimeRoom: () => null }));
vi.mock("@/components/private/audio-call-controls", () => ({ AudioCallControls: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockConnectionFetch(presenceState: string, createdCall?: Record<string, unknown>, lastSeenAt = new Date().toISOString()) {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  vi.stubGlobal("fetch", (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    if (url === "/api/calls" && init?.method === "POST") return Response.json({ ok: true, call: createdCall });
    if (url === "/api/calls") return Response.json({ ok: true, call: null });
    if (url === "/api/presence") return Response.json({ ok: true, peer: { participant: "B", state: presenceState, lastSeenAt } });
    throw new Error(`Unexpected request to ${url}`);
  }) as typeof fetch);
  return requests;
}

describe("ConnectionPanel offline calling and presence", () => {
  it.each([
    ["available", "Participant B is Online"],
    ["away", "Participant B is Online (Away)"],
    ["busy", "Participant B is Online (Busy)"],
    ["offline", "Participant B is Offline"],
    ["unknown", "Participant B is Offline"],
  ])("shows server-backed %s presence", async (state, label) => {
    mockConnectionFetch(state);
    render(<ConnectionPanel participant="A" peerDeviceId="device-b" />);

    const callButton = await screen.findByRole("button", { name: "Call Participant B" });
    await waitFor(() => expect(screen.getByText(label)).toBeTruthy());
    expect((callButton as HTMLButtonElement).disabled).toBe(false);
  });

  it("starts a call even when the server reports the recipient offline", async () => {
    const call = { id: "call-1", caller: "A", callee: "B", state: "ringing", expiresAt: "2026-12-04T12:00:45.000Z" };
    const requests = mockConnectionFetch("offline", call);
    render(<ConnectionPanel participant="A" peerDeviceId="device-b" />);

    fireEvent.click(await screen.findByRole("button", { name: "Call Participant B" }));
    await screen.findByRole("button", { name: "Cancel request" });

    const callRequest = requests.find(({ url, init }) => url === "/api/calls" && init?.method === "POST");
    expect(JSON.parse(String(callRequest?.init?.body))).toEqual({ action: "initiate", callId: null });
    expect(screen.getByText("Participant B is Offline")).toBeTruthy();
  });

  it("treats stale server presence as offline", async () => {
    mockConnectionFetch("busy", undefined, new Date(Date.now() - 61_000).toISOString());
    render(<ConnectionPanel participant="A" peerDeviceId="device-b" />);

    await screen.findByText("Participant B is Offline");
    expect((await screen.findByRole("button", { name: "Call Participant B" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
