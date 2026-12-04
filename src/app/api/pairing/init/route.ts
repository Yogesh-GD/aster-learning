import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { DEVICE_COOKIE_NAME, generateDeviceCredential, hashDeviceCredential, sessionCookieOptions } from "@/server/auth/crypto";
import { getAuthConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { isSameOriginRequest, authErrorResponse } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

const schema = z.object({ label: z.string().trim().min(1).max(80).default("This device") });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated") return authErrorResponse("AUTH_SESSION_REQUIRED", "Sign in again to pair this device.", 401);
  if (status.deviceId) return authErrorResponse("DEVICE_ALREADY_PAIRED", "This device is already paired.", 409);
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return authErrorResponse("PAIRING_INVALID", "Enter a device name of up to 80 characters.", 400);

  try {
    const config = getAuthConfig();
    const store = new SupabaseAuthStore(config);
    const limit = await consumeScopedAttempt(request, config, store, "pairing-init", 5, 900, 900);
    if (!limit.allowed) return authErrorResponse("PAIRING_RATE_LIMITED", "Too many pairing attempts. Try again later.", 429, { "Retry-After": String(Math.max(1, limit.retryAfterSeconds)) });
    const credential = generateDeviceCredential();
    const requestId = await store.createPairingRequest(status.sessionId, hashDeviceCredential(credential), body.data.label, new Date());
    logAuthEvent("DEVICE_PAIRING_STARTED");
    const response = NextResponse.json({ ok: true, requestId, expiresInSeconds: 300 }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    response.cookies.set(DEVICE_COOKIE_NAME, credential, { ...sessionCookieOptions(config.secureCookies, 300), expires: new Date(Date.now() + 300_000) });
    return response;
  } catch {
    logAuthEvent("AUTH_STORAGE_ERROR", "error");
    return authErrorResponse("PAIRING_UNAVAILABLE", "Pairing is temporarily unavailable.", 503);
  }
}
