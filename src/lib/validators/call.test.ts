import { describe, expect, it, vi } from "vitest";
import { callSignalPayloadSchema, signalTicketSchema } from "@/lib/validators/call";
import { issueSignalTicket, readSignalTicket, signalPayloadHash } from "@/server/realtime/signal-ticket";

describe("call signaling validation", () => {
  it("accepts bounded SDP descriptions and rejects malformed or oversized SDP", () => {
    expect(callSignalPayloadSchema.safeParse({ type: "offer", sdp: "v=0\r\n" }).success).toBe(true);
    expect(callSignalPayloadSchema.safeParse({ type: "offer", sdp: "" }).success).toBe(false);
    expect(callSignalPayloadSchema.safeParse({ type: "offer", sdp: "x".repeat(32_001) }).success).toBe(false);
  });

  it("rejects a signal event that has no valid call identifier", () => {
    expect(signalTicketSchema.safeParse({ callId: "invalid", event: "offer", payload: { type: "offer", sdp: "v=0" } }).success).toBe(false);
  });

  it("signs short-lived call tickets and rejects payload tampering or expiry", () => {
    vi.stubEnv("SUPABASE_JWT_SECRET", "test-only-signing-secret-long-enough-for-hmac");
    const now = Date.now();
    const payload = { type: "offer" as const, sdp: "v=0\r\n" };
    const ticket = issueSignalTicket({ callId: "32c55b3b-6b3e-43c6-a515-a2ef37dd8132", participant: "A", deviceId: "f4fae23b-20cf-4c1f-a23f-65f3a8994b7a", sessionId: "c74fb41b-8c59-47f3-9eaa-a70a0aa7a2ac", event: "offer", payloadHash: signalPayloadHash(payload) }, now);
    expect(readSignalTicket(ticket, now)?.participant).toBe("A");
    expect(readSignalTicket(ticket, now + 91_000)).toBeNull();
    expect(readSignalTicket(`${ticket.slice(0, -1)}x`, now)).toBeNull();
    vi.unstubAllEnvs();
  });
});
