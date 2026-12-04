import { randomUUID } from "node:crypto";

export type AuthEvent =
  | "AUTH_CONFIGURATION_ERROR" | "AUTH_LOGIN_SUCCESS" | "AUTH_LOGIN_FAILED" | "AUTH_RATE_LIMITED" | "AUTH_SESSION_CREATED" | "AUTH_SESSION_EXPIRED" | "AUTH_SESSION_REVOKED" | "AUTH_SESSION_LOOKUP_FAILED" | "AUTH_LOGOUT_SUCCESS" | "AUTH_UNAUTHORIZED_ACCESS" | "AUTH_CSRF_REJECTED" | "AUTH_STORAGE_ERROR"
  | "DEVICE_PAIRING_STARTED" | "DEVICE_PAIRING_CONFIRMED" | "DEVICE_PAIRING_REJECTED" | "DEVICE_REVOKED" | "DEVICE_UNAUTHORIZED"
  | "PRESENCE_CONNECTED" | "PRESENCE_DISCONNECTED" | "PRESENCE_STALE" | "CALL_INITIATED" | "CALL_RINGING" | "CALL_ACCEPTED" | "CALL_DECLINED" | "CALL_EXPIRED" | "CALL_ENDED" | "SIGNALING_DISCONNECTED" | "WEBRTC_FAILED" | "AUDIO_PERMISSION_DENIED"
  | "PUSH_SUBSCRIPTION_CREATED" | "PUSH_SUBSCRIPTION_DELETED" | "PUSH_DELIVERY_SENT" | "PUSH_DELIVERY_FAILED" | "PUSH_SUBSCRIPTION_INVALID" | "HEALTH_CHECK_FAILED" | "APP_ERROR";

type EventContext = { correlationId?: string; callId?: string; participant?: "A" | "B"; stage?: string; operation?: string; httpStatus?: number; errorCode?: string; retryable?: boolean };
export const newCorrelationId = () => randomUUID();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function correlationIdFrom(request: Request) {
  const candidate = request.headers.get("x-correlation-id");
  return candidate && uuid.test(candidate) ? candidate : newCorrelationId();
}
const sensitiveKey = /(password|session|cookie|token|secret|credential|endpoint|p256dh|auth|audio|media|private.?key|payload|stack)/i;
export function redactLogFields(input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, sensitiveKey.test(key) ? "[REDACTED]" : typeof value === "string" ? value.slice(0, 160) : value]));
}
const categories: Record<string, string> = { AUTH: "authentication", DEVICE: "device-pairing", PRESENCE: "presence", CALL: "call-state", SIGNALING: "signaling", WEBRTC: "webrtc", AUDIO: "audio", PUSH: "push", HEALTH: "health", APP: "application" };
let lastPresenceStaleLog = 0;
export function logAuthEvent(event: AuthEvent, level: "info" | "warn" | "error" = "info", context: EventContext = {}) {
  if (event === "PRESENCE_STALE") { const now = Date.now(); if (now - lastPresenceStaleLog < 60_000) return; lastPresenceStaleLog = now; }
  const prefix = event.split("_")[0];
  const record = redactLogFields({ timestamp: new Date().toISOString(), severity: level, category: categories[prefix] ?? "application", event, correlationId: context.correlationId ?? newCorrelationId(), ...(context.callId && { callId: context.callId }), ...(context.participant && { participant: context.participant }), stage: context.stage ?? "server", ...(context.operation && { operation: context.operation }), ...(context.httpStatus !== undefined && { httpStatus: context.httpStatus }), errorCode: context.errorCode ?? (level === "error" ? event : undefined), retryable: context.retryable ?? (level === "error"), environment: process.env.NODE_ENV ?? "unknown" });
  (level === "error" ? console.error : level === "warn" ? console.warn : console.info)(JSON.stringify(record));
}
