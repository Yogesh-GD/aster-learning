import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { DEVICE_COOKIE_NAME, hashDeviceCredential, sessionCookieOptions } from "@/server/auth/crypto";
import { getAuthConfig } from "@/server/auth/config";
import { isSameOriginRequest, authErrorResponse } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

const schema = z.object({ requestId: z.uuid() });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { jar, status } = await getDeviceRequestContext();
  if (status.state !== "authenticated") return authErrorResponse("AUTH_SESSION_REQUIRED", "Your session expired. Sign in again.", 401);
  if (status.deviceId) return authErrorResponse("DEVICE_ALREADY_PAIRED", "This device is already paired.", 409);
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return authErrorResponse("PAIRING_INVALID", "The pairing request is invalid or expired.", 400);
  const credential = jar.get(DEVICE_COOKIE_NAME)?.value;
  if (!credential) return authErrorResponse("PAIRING_INVALID", "Restart pairing on this device.", 400);

  try {
    const config = getAuthConfig();
    const store = new SupabaseAuthStore(config);
    const now = new Date();
    const devices = await store.listDevices();
    if (devices.some((device) => device.participant === "A" && !device.revoked_at)) return authErrorResponse("PAIRING_APPROVAL_REQUIRED", "Participant A must approve this request from the paired device.", 403);
    const pending = await store.getPairingRequest(status.sessionId, body.data.requestId, now);
    if (!pending || pending.state !== "pending" || !await store.pairingCredentialMatches(status.sessionId, body.data.requestId, hashDeviceCredential(credential))) {
      logAuthEvent("DEVICE_PAIRING_REJECTED", "warn");
      return authErrorResponse("PAIRING_INVALID", "The pairing request is invalid or expired.", 409);
    }
    const rows = await store.confirmPairing(status.sessionId, body.data.requestId, null, now);
    const paired = rows[0];
    if (!paired?.device_id || !paired.participant) return authErrorResponse("PAIRING_INVALID", "This device could not be paired.", 409);
    logAuthEvent("DEVICE_PAIRING_CONFIRMED");
    const response = NextResponse.json({ ok: true, participant: paired.participant }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    response.cookies.set(DEVICE_COOKIE_NAME, credential, { ...sessionCookieOptions(config.secureCookies, 5 * 365 * 24 * 60 * 60), expires: new Date(Date.now() + 5 * 365 * 24 * 60 * 60_000) });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("PAIRING_SLOTS_FULL")) return authErrorResponse("PAIRING_FULL", "Both participant devices are already paired.", 409);
    if (message.includes("SESSION_INVALID")) return authErrorResponse("AUTH_SESSION_REQUIRED", "Your session expired. Sign in again.", 401);
    if (message.includes("APPROVAL_REQUIRED")) return authErrorResponse("PAIRING_APPROVAL_REQUIRED", "Participant A must approve this request from the paired device.", 403);
    logAuthEvent("AUTH_STORAGE_ERROR", "error");
    return authErrorResponse("PAIRING_UNAVAILABLE", "Pairing is temporarily unavailable.", 503);
  }
}
