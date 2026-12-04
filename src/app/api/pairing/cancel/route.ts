import { NextRequest } from "next/server";
import { z } from "zod";
import { getDeviceRequestContext, deviceCredentialHash } from "@/server/auth/device";
import { getAuthStoreConfig } from "@/server/auth/config";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { SupabaseAuthStore } from "@/server/auth/store";
import { logAuthEvent } from "@/server/auth/logger";

const schema = z.object({ requestId: z.uuid() });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { jar, status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || status.deviceId) return authErrorResponse("AUTH_SESSION_REQUIRED", "This pairing request is no longer available.", 401);
  const body = schema.safeParse(await request.json().catch(() => null));
  const credential = jar.get("aster_paired_device")?.value;
  if (!body.success || !credential) return authErrorResponse("PAIRING_INVALID", "The pairing request is invalid.", 400);
  try {
    const store = new SupabaseAuthStore(getAuthStoreConfig());
    const now = new Date();
    const pending = await store.getPairingRequest(status.sessionId, body.data.requestId, now);
    if (!pending || pending.state !== "pending" || !await store.pairingCredentialMatches(status.sessionId, body.data.requestId, deviceCredentialHash(credential))) return authErrorResponse("PAIRING_INVALID", "The pairing request is invalid or expired.", 409);
    await store.cancelPairingRequest(status.sessionId, body.data.requestId);
    logAuthEvent("DEVICE_PAIRING_REJECTED", "info");
    return authSuccessResponse({ ok: true, cancelled: true });
  } catch {
    return authErrorResponse("PAIRING_UNAVAILABLE", "The pairing request could not be cancelled.", 503);
  }
}
