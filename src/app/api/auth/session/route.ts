import type { NextRequest } from "next/server";
import { authErrorResponse, authSuccessResponse } from "@/server/auth/origin";
import { SESSION_COOKIE_NAME } from "@/server/auth/crypto";
import { logAuthEvent } from "@/server/auth/logger";
import { validateSessionToken } from "@/server/auth/session";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await validateSessionToken(token, request.cookies.get("aster_paired_device")?.value);
  if (session.state === "unavailable") {
    return authErrorResponse("AUTH_SERVICE_UNAVAILABLE", "Private access is temporarily unavailable. Try again later.", 503);
  }
  if (session.state === "unauthenticated" || session.state === "device-unauthorized") {
    logAuthEvent("AUTH_UNAUTHORIZED_ACCESS", "warn");
    return authSuccessResponse({ ok: true, authenticated: false });
  }
  return authSuccessResponse({ ok: true, authenticated: true, paired: Boolean(session.deviceId), participant: session.participant });
}
