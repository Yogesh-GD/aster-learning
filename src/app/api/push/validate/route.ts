import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { authErrorResponse, authSuccessResponse } from "@/server/auth/origin";
import { SupabaseAuthStore } from "@/server/auth/store";

const schema = z.string().uuid();
export async function GET(request: Request) {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "Sign in on a paired device to view incoming calls.", 401);
  const callId = schema.safeParse(new URL(request.url).searchParams.get("callId"));
  if (!callId.success) return authSuccessResponse({ ok: true, valid: false });
  try {
    const config = getAuthConfig(); const store = new SupabaseAuthStore(config);
    const limit = await consumeScopedAttempt(request, config, store, "push-validate", 60, 60, 60);
    if (!limit.allowed) return authErrorResponse("PUSH_RATE_LIMITED", "Too many notification checks.", 429, { "Retry-After": String(Math.max(1, limit.retryAfterSeconds)) });
    const call = await store.currentCall(new Date());
    const valid = Boolean(call && call.id === callId.data && call.callee === status.participant && call.state === "ringing" && Date.parse(call.expires_at) > Date.now());
    return authSuccessResponse({ ok: true, valid });
  } catch { return authErrorResponse("CALL_SERVICE_UNAVAILABLE", "Call state is temporarily unavailable.", 503); }
}
