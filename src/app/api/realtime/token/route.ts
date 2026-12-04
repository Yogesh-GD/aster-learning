import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { getDeviceRequestContext } from "@/server/auth/device";
import { SupabaseAuthStore } from "@/server/auth/store";
import { getAuthStoreConfig } from "@/server/auth/config";
import { issueRealtimeJwt } from "@/server/realtime/token";
import { authErrorResponse } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";

export async function GET() {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before connecting to realtime.", 401);
  try {
    const env = getServerEnv();
    const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const apiKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    if (!url || !apiKey) throw new Error("Realtime is not configured.");
    const jwt = issueRealtimeJwt({ deviceId: status.deviceId, sessionId: status.sessionId });
    const roster = (await new SupabaseAuthStore(getAuthStoreConfig()).listDevices()).filter((device) => !device.revoked_at).map(({ id, participant }) => ({ id, participant }));
    return NextResponse.json({ ok: true, token: jwt.token, expiresIn: jwt.expiresIn, url, apiKey, deviceId: status.deviceId, roster }, { headers: { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  } catch {
    logAuthEvent("AUTH_CONFIGURATION_ERROR", "error");
    return authErrorResponse("REALTIME_NOT_CONFIGURED", "Secure realtime is not configured.", 503);
  }
}
