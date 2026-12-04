import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { DEVICE_COOKIE_NAME, SESSION_COOKIE_NAME, sessionCookieOptions } from "@/server/auth/crypto";
import { getAuthConfig, getAuthStoreConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

const revokeSchema = z.object({ deviceId: z.uuid() });

export async function GET() {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before managing devices.", 401);
  try {
    const devices = await new SupabaseAuthStore(getAuthStoreConfig()).listDevices();
    return authSuccessResponse({ ok: true, devices: devices.map(({ id, participant, label, created_at, last_seen_at, revoked_at }) => ({ id, participant, label, createdAt: created_at, lastSeenAt: last_seen_at, revokedAt: revoked_at })) });
  } catch {
    return authErrorResponse("DEVICE_STORAGE_UNAVAILABLE", "Device information is temporarily unavailable.", 503);
  }
}

export async function DELETE(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before managing devices.", 401);
  const body = revokeSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return authErrorResponse("DEVICE_INVALID", "Select a valid paired device.", 400);

  try {
    const config = getAuthConfig();
    const store = new SupabaseAuthStore(config);
    const attempt = await consumeScopedAttempt(request, config, store, "device-revoke", 10, 900, 900);
    if (!attempt.allowed) return authErrorResponse("DEVICE_RATE_LIMITED", "Too many device-management attempts. Try again later.", 429, { "Retry-After": String(Math.max(1, attempt.retryAfterSeconds)) });
    const devices = await store.listDevices();
    const target = devices.find((device) => device.id === body.data.deviceId && !device.revoked_at);
    const authorized = status.participant === "A" || status.deviceId === body.data.deviceId;
    if (!target || !authorized) return authErrorResponse("DEVICE_UNAUTHORIZED", "You are not authorized to revoke that device.", 403);
    const revoked = await store.revokeDevice(target.id, new Date());
    if (!revoked) return authErrorResponse("DEVICE_NOT_ACTIVE", "That device is no longer active.", 409);
    logAuthEvent("DEVICE_REVOKED", "warn");
    const response = NextResponse.json({ ok: true, revoked: true }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    if (status.deviceId === target.id) {
      const secure = process.env.NODE_ENV === "production";
      response.cookies.set(SESSION_COOKIE_NAME, "", { ...sessionCookieOptions(secure, 0), expires: new Date(0) });
      response.cookies.set(DEVICE_COOKIE_NAME, "", { ...sessionCookieOptions(secure, 0), expires: new Date(0) });
    }
    return response;
  } catch {
    logAuthEvent("AUTH_STORAGE_ERROR", "error");
    return authErrorResponse("DEVICE_STORAGE_UNAVAILABLE", "Device revocation is temporarily unavailable.", 503);
  }
}
