import { NextRequest } from "next/server";
import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthConfig, getAuthStoreConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { correlationIdFrom, logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";
import { decryptSubscription } from "@/server/push/crypto";
import { sendIncomingCall } from "@/server/push/web-push";

const callSchema = z.object({ action: z.enum(["initiate", "accept", "decline", "cancel", "end", "connecting", "active", "failed"]), callId: z.uuid().nullable().optional() });

export async function GET() {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before accessing call state.", 401);
  try {
    const store = new SupabaseAuthStore(getAuthStoreConfig());
    const expired = await store.cleanupCallSessions(new Date());
    if (expired > 0) logAuthEvent("CALL_EXPIRED", "info");
    const call = await store.currentCall(new Date());
    if (call && status.participant !== call.caller && status.participant !== call.callee) return authErrorResponse("CALL_UNAUTHORIZED", "This call is not available to this device.", 403);
    return authSuccessResponse({ ok: true, call: call ? { id: call.id, caller: call.caller, callee: call.callee, state: call.state, expiresAt: call.expires_at } : null });
  } catch {
    return authErrorResponse("CALL_SERVICE_UNAVAILABLE", "Call state is temporarily unavailable.", 503);
  }
}

export async function POST(request: NextRequest) {
  const correlationId = correlationIdFrom(request);
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before managing call state.", 401);
  const body = callSchema.safeParse(await request.json().catch(() => null));
  if (!body.success || (body.data.action === "initiate" && body.data.callId)) return authErrorResponse("CALL_INVALID", "The call request is invalid.", 400);
  try {
    const config = getAuthConfig();
    const store = new SupabaseAuthStore(config);
    const attempt = await consumeScopedAttempt(request, config, store, "call-state", 30, 60, 60);
    if (!attempt.allowed) return authErrorResponse("CALL_RATE_LIMITED", "Too many call requests. Try again later.", 429, { "Retry-After": String(Math.max(1, attempt.retryAfterSeconds)) });
    const call = (await store.transitionCall(status.sessionId, body.data.callId ?? null, body.data.action, new Date()))[0];
    if (!call?.call_id) return authErrorResponse("CALL_INVALID", "The call request could not be applied.", 409);
    const event = body.data.action === "initiate" ? "CALL_INITIATED" : body.data.action === "accept" ? "CALL_ACCEPTED" : body.data.action === "decline" ? "CALL_DECLINED" : body.data.action === "end" || body.data.action === "cancel" ? "CALL_ENDED" : null;
    if (event) logAuthEvent(event, "info", { correlationId, callId: call.call_id, participant: status.participant, stage: body.data.action });
    if (body.data.action === "initiate") logAuthEvent("CALL_RINGING", "info", { correlationId, callId: call.call_id, participant: status.participant, stage: "incoming-call" });
    if (body.data.action === "initiate") {
      try {
        await store.cleanupPushRecords(new Date());
        const delivery = (await store.reservePushDelivery(status.sessionId, call.call_id, new Date()))[0];
        if (delivery) {
          try {
            const subscription = decryptSubscription(delivery.ciphertext, delivery.iv, delivery.tag);
            await sendIncomingCall(subscription, call.call_id);
            await store.finishPushDelivery(delivery.delivery_id, "sent", null, new Date());
            logAuthEvent("PUSH_DELIVERY_SENT", "info", { correlationId, callId: call.call_id, participant: call.callee as "A" | "B", stage: "incoming-call" });
          } catch (pushError) {
            const statusCode = typeof pushError === "object" && pushError !== null && "statusCode" in pushError ? Number(pushError.statusCode) : 0;
            const errorCode = statusCode === 404 || statusCode === 410 ? "PUSH_SUBSCRIPTION_EXPIRED" : "PUSH_DELIVERY_UNAVAILABLE";
            await store.finishPushDelivery(delivery.delivery_id, "failed", errorCode, new Date()).catch(() => undefined);
            if (statusCode === 404 || statusCode === 410) await store.removePushSubscription(delivery.endpoint_hash).catch(() => undefined);
            logAuthEvent("PUSH_DELIVERY_FAILED", "warn", { correlationId, callId: call.call_id, participant: call.callee as "A" | "B", stage: "incoming-call", errorCode, retryable: statusCode === 429 || statusCode >= 500 });
          }
        }
      } catch { logAuthEvent("PUSH_DELIVERY_FAILED", "warn", { correlationId, callId: call.call_id, stage: "delivery-reservation", errorCode: "PUSH_DELIVERY_UNAVAILABLE" }); }
    }
    if (call.state === "missed") logAuthEvent("CALL_EXPIRED", "info");
    return authSuccessResponse({ ok: true, call: { id: call.call_id, caller: call.caller, callee: call.callee, state: call.state, expiresAt: call.expires_at } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("CALL_TRANSITION_INVALID")) return authErrorResponse("CALL_TRANSITION_INVALID", "That call action is not valid in the current state.", 409);
    if (message.includes("CALL_UNAUTHORIZED")) return authErrorResponse("CALL_UNAUTHORIZED", "This call is not available to this device.", 403);
    if (message.includes("SESSION_INVALID") || message.includes("DEVICE_INVALID")) return authErrorResponse("DEVICE_UNAUTHORIZED", "This device session is no longer authorized.", 401);
    if (message.includes("duplicate key") || message.includes("23505")) return authErrorResponse("CALL_ALREADY_ACTIVE", "A call is already in progress.", 409);
    logAuthEvent("AUTH_STORAGE_ERROR", "error");
    return authErrorResponse("CALL_SERVICE_UNAVAILABLE", "Call state is temporarily unavailable.", 503);
  }
}
