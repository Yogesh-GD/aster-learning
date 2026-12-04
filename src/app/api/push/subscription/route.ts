import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthConfig, getAuthStoreConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";
import { encryptSubscription, hashPushEndpoint } from "@/server/push/crypto";
import { readBoundedJson } from "@/server/auth/request-body";

function isTrustedPushEndpoint(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === "fcm.googleapis.com" || host.endsWith(".push.services.mozilla.com") || host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com"));
  } catch { return false; }
}
const schema = z.object({ endpoint: z.url().refine(isTrustedPushEndpoint), expirationTime: z.number().positive().nullable().optional(), keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{20,32}$/) }) });
export async function GET() {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device to manage notifications.", 401);
  try { const enabled = await new SupabaseAuthStore(getAuthStoreConfig()).hasPushSubscription(status.deviceId, new Date()); return authSuccessResponse({ ok: true, enabled }); }
  catch { return authErrorResponse("PUSH_STORAGE_UNAVAILABLE", "Notification settings are temporarily unavailable.", 503); }
}
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before registering notifications.", 401);
  const body = schema.safeParse(await readBoundedJson(request, 12_000).catch(() => null));
  if (!body.success) return authErrorResponse("PUSH_SUBSCRIPTION_INVALID", "The browser subscription is invalid.", 400);
  try {
    const config = getAuthConfig(); const store = new SupabaseAuthStore(config);
    const limit = await consumeScopedAttempt(request, config, store, "push-subscription", 8, 900, 900);
    if (!limit.allowed) return authErrorResponse("PUSH_RATE_LIMITED", "Too many notification changes. Try again later.", 429, { "Retry-After": String(Math.max(1, limit.retryAfterSeconds)) });
    const encrypted = encryptSubscription(body.data);
    await store.registerPushSubscription(status.sessionId, hashPushEndpoint(body.data.endpoint), { ...encrypted, expiresAt: body.data.expirationTime ? new Date(body.data.expirationTime).toISOString() : null }, new Date());
    logAuthEvent("PUSH_SUBSCRIPTION_CREATED", "info", { participant: status.participant, stage: "subscription-registration" });
    return authSuccessResponse({ ok: true });
  } catch {
    logAuthEvent("PUSH_DELIVERY_FAILED", "warn", { participant: status.participant, stage: "subscription-registration", errorCode: "PUSH_STORAGE_UNAVAILABLE" });
    return authErrorResponse("PUSH_STORAGE_UNAVAILABLE", "Notification settings are temporarily unavailable.", 503);
  }
}
export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before changing notifications.", 401);
  try {
    const config = getAuthConfig(); const store = new SupabaseAuthStore(config);
    const limit = await consumeScopedAttempt(request, config, store, "push-subscription", 8, 900, 900);
    if (!limit.allowed) return authErrorResponse("PUSH_RATE_LIMITED", "Too many notification changes. Try again later.", 429);
    await store.deletePushSubscription(status.sessionId, new Date());
    logAuthEvent("PUSH_SUBSCRIPTION_DELETED", "info", { participant: status.participant, stage: "subscription-deletion" });
    return authSuccessResponse({ ok: true });
  } catch { return authErrorResponse("PUSH_STORAGE_UNAVAILABLE", "Notification settings are temporarily unavailable.", 503); }
}
