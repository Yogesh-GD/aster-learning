import { getServerEnv } from "@/lib/env";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthStoreConfig } from "@/server/auth/config";
import { SupabaseAuthStore } from "@/server/auth/store";
import { authErrorResponse, authSuccessResponse } from "@/server/auth/origin";

export async function GET() {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId) return authErrorResponse("DEVICE_UNAUTHORIZED", "This device is not authorized for calls.", 401);
  try {
    const call = await new SupabaseAuthStore(getAuthStoreConfig()).currentCall(new Date());
    if (!call || !["accepted", "connecting", "active"].includes(call.state) || (status.participant !== call.caller && status.participant !== call.callee)) return authErrorResponse("CALL_NOT_ACCEPTED", "Audio setup is available only after a call is accepted.", 409);
    const env = getServerEnv();
    const iceServers: RTCIceServer[] = [{ urls: env.STUN_SERVER_URL?.trim() || "stun:stun.l.google.com:19302" }];
    const turnUrl = env.TURN_SERVER_URL?.trim();
    if (turnUrl) {
      if (!env.TURN_USERNAME?.trim() || !env.TURN_CREDENTIAL?.trim()) return authErrorResponse("TURN_NOT_CONFIGURED", "TURN is configured without valid credentials.", 503);
      iceServers.push({ urls: turnUrl, username: env.TURN_USERNAME.trim(), credential: env.TURN_CREDENTIAL.trim() });
    }
    return authSuccessResponse({ ok: true, iceServers });
  } catch {
    return authErrorResponse("ICE_CONFIGURATION_UNAVAILABLE", "Connection settings are temporarily unavailable.", 503);
  }
}
