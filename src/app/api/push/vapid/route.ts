import { getDeviceRequestContext } from "@/server/auth/device";
import { authErrorResponse, authSuccessResponse } from "@/server/auth/origin";
import { pushConfigured, vapidPublicKey } from "@/server/push/web-push";
export async function GET() {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device to enable notifications.", 401);
  try { if (!pushConfigured()) throw new Error("PUSH_NOT_CONFIGURED"); return authSuccessResponse({ ok: true, publicKey: vapidPublicKey() }); }
  catch { return authErrorResponse("PUSH_UNAVAILABLE", "Notifications are not configured on this service.", 503); }
}
