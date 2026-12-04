import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse } from "@/server/auth/origin";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthStoreConfig } from "@/server/auth/config";
import { DEVICE_COOKIE_NAME, sessionCookieOptions } from "@/server/auth/crypto";
import { SupabaseAuthStore } from "@/server/auth/store";

const querySchema = z.object({ requestId: z.uuid().optional() });

export async function GET(request: NextRequest) {
  const { jar, status } = await getDeviceRequestContext();
  if (status.state !== "authenticated") return authErrorResponse("DEVICE_UNAUTHORIZED", "This session is not authorized for pairing information.", 401);
  try {
    const store = new SupabaseAuthStore(getAuthStoreConfig());
    const params = querySchema.safeParse({ requestId: request.nextUrl.searchParams.get("requestId") ?? undefined });
    if (!params.success) return authErrorResponse("PAIRING_INVALID", "The pairing request is invalid.", 400);
    const devices = await store.listDevices();
    let pairingRequest = null;
    if (params.data.requestId) pairingRequest = await store.getPairingRequest(status.sessionId, params.data.requestId, new Date());
    const response = NextResponse.json({
      ok: true,
      paired: Boolean(status.deviceId),
      participant: status.participant,
      slots: (['A', 'B'] as const).map((participant) => ({ participant, paired: devices.some((device) => device.participant === participant && !device.revoked_at) })),
      pairingRequest: pairingRequest ? { state: pairingRequest.state, expiresAt: pairingRequest.expires_at } : undefined,
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    if (status.deviceId && jar.get(DEVICE_COOKIE_NAME)?.value) {
      const secure = process.env.NODE_ENV === "production";
      response.cookies.set(DEVICE_COOKIE_NAME, jar.get(DEVICE_COOKIE_NAME)!.value, { ...sessionCookieOptions(secure, 5 * 365 * 24 * 60 * 60), expires: new Date(Date.now() + 5 * 365 * 24 * 60 * 60_000) });
    }
    return response;
  } catch {
    return authErrorResponse("PAIRING_UNAVAILABLE", "Pairing status is temporarily unavailable.", 503);
  }
}
