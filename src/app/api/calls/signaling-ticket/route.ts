import { NextRequest } from "next/server";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { readBoundedJson } from "@/server/auth/request-body";
import { signalTicketSchema } from "@/lib/validators/call";
import { signalPayloadHash, issueSignalTicket } from "@/server/realtime/signal-ticket";
import { SupabaseAuthStore } from "@/server/auth/store";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "This device is not authorized for signaling.", 401);
  let body: unknown;
  try { body = await readBoundedJson(request, 48_000); } catch (error) { return authErrorResponse("SIGNAL_INVALID", error instanceof RangeError ? "The signaling message is too large." : "The signaling message is invalid.", error instanceof RangeError ? 413 : 400); }
  const parsed = signalTicketSchema.safeParse(body);
  if (!parsed.success) return authErrorResponse("SIGNAL_INVALID", "The signaling message is invalid.", 400);
  const payload = parsed.data.payload;
  if ((parsed.data.event === "offer" && (!payload || !("type" in payload) || payload.type !== "offer")) || (parsed.data.event === "answer" && (!payload || !("type" in payload) || payload.type !== "answer")) || (parsed.data.event === "ice" && payload !== null && !("candidate" in payload))) return authErrorResponse("SIGNAL_INVALID", "The signaling message does not match its event.", 400);
  try {
    const config = getAuthConfig();
    const store = new SupabaseAuthStore(config);
    const limit = await consumeScopedAttempt(request, config, store, "call-signal", 120, 60, 60);
    if (!limit.allowed) return authErrorResponse("SIGNAL_RATE_LIMITED", "Signaling is being rate limited.", 429);
    const call = await store.currentCall(new Date());
    if (!call || call.id !== parsed.data.callId || !["accepted", "connecting", "active"].includes(call.state)) return authErrorResponse("CALL_NOT_ACCEPTED", "Signaling is unavailable until the call is accepted.", 409);
    if ((status.participant !== call.caller && status.participant !== call.callee) || (parsed.data.event === "offer" && status.participant !== call.caller) || (parsed.data.event === "answer" && status.participant !== call.callee)) return authErrorResponse("SIGNAL_UNAUTHORIZED", "This signaling action is not allowed for this participant.", 403);
    const ticket = issueSignalTicket({ callId: call.id, participant: status.participant, deviceId: status.deviceId, sessionId: status.sessionId, event: parsed.data.event, payloadHash: signalPayloadHash(payload) });
    return authSuccessResponse({ ok: true, ticket, participant: status.participant });
  } catch {
    return authErrorResponse("SIGNALING_UNAVAILABLE", "Secure signaling could not be authorized.", 503);
  }
}
