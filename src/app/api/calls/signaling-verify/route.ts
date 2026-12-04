import { NextRequest } from "next/server";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { readBoundedJson } from "@/server/auth/request-body";
import { verifySignalSchema } from "@/lib/validators/call";
import { readSignalTicket, signalPayloadHash } from "@/server/realtime/signal-ticket";
import { SupabaseAuthStore } from "@/server/auth/store";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "This device is not authorized for signaling.", 401);
  let body: unknown;
  try { body = await readBoundedJson(request, 48_000); } catch (error) { return authErrorResponse("SIGNAL_INVALID", error instanceof RangeError ? "The signaling message is too large." : "The signaling message is invalid.", error instanceof RangeError ? 413 : 400); }
  const parsed = verifySignalSchema.safeParse(body);
  if (!parsed.success) return authErrorResponse("SIGNAL_INVALID", "The signaling message is invalid.", 400);
  const claims = readSignalTicket(parsed.data.ticket);
  if (!claims || claims.callId !== parsed.data.callId || claims.event !== parsed.data.event || claims.payloadHash !== signalPayloadHash(parsed.data.payload) || claims.participant === status.participant) return authErrorResponse("SIGNAL_UNAUTHORIZED", "The signaling message could not be verified.", 403);
  try {
    const config = getAuthConfig();
    const store = new SupabaseAuthStore(config);
    const limit = await consumeScopedAttempt(request, config, store, "call-signal-verify", 120, 60, 60);
    if (!limit.allowed) return authErrorResponse("SIGNAL_RATE_LIMITED", "Signaling is being rate limited.", 429);
    const call = await store.currentCall(new Date());
    const senderParticipant = await store.sessionIsActive(claims.sessionId, claims.deviceId, new Date());
    if (!call || call.id !== claims.callId || !["accepted", "connecting", "active"].includes(call.state) || ![call.caller, call.callee].includes(claims.participant) || senderParticipant !== claims.participant) return authErrorResponse("SIGNAL_UNAUTHORIZED", "The call or sender is no longer authorized.", 403);
    if ((parsed.data.event === "offer" && claims.participant !== call.caller) || (parsed.data.event === "answer" && claims.participant !== call.callee)) return authErrorResponse("SIGNAL_UNAUTHORIZED", "The sender is not authorized for that signaling event.", 403);
    return authSuccessResponse({ ok: true, senderParticipant: claims.participant, payload: parsed.data.payload });
  } catch {
    return authErrorResponse("SIGNALING_UNAVAILABLE", "Signaling could not be verified.", 503);
  }
}
