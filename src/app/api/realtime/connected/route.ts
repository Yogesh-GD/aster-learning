import { NextRequest } from "next/server";
import { getDeviceRequestContext } from "@/server/auth/device";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId) return authErrorResponse("DEVICE_UNAUTHORIZED", "This device is no longer authorized.", 401);
  logAuthEvent("PRESENCE_CONNECTED");
  return authSuccessResponse({ ok: true });
}
