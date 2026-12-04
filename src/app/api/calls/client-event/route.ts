import { NextRequest } from "next/server";
import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";

const schema = z.object({ event: z.enum(["WEBRTC_FAILED", "AUDIO_PERMISSION_DENIED", "SIGNALING_DISCONNECTED"]) });

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId) return authErrorResponse("DEVICE_UNAUTHORIZED", "This device is not authorized.", 401);
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return authErrorResponse("EVENT_INVALID", "The event is invalid.", 400);
  logAuthEvent(body.data.event, body.data.event === "WEBRTC_FAILED" ? "error" : "warn");
  return authSuccessResponse({ ok: true });
}
