import { NextResponse, type NextRequest } from "next/server";
import { DEVICE_COOKIE_NAME, SESSION_COOKIE_NAME, sessionCookieOptions } from "@/server/auth/crypto";
import { isSameOriginRequest } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { revokeCurrentSession } from "@/server/auth/session";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    logAuthEvent("AUTH_CSRF_REJECTED", "warn");
    return NextResponse.json({ ok: false, error: { code: "AUTH_ORIGIN_INVALID", message: "This request could not be verified. Refresh the page and try again." } }, { status: 403, headers: { "Cache-Control": "no-store, max-age=0" } });
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const result = await revokeCurrentSession(token, request.cookies.get(DEVICE_COOKIE_NAME)?.value);
  const response = result.ok
    ? NextResponse.json({ ok: true, authenticated: false }, { headers: { "Cache-Control": "no-store, max-age=0" } })
    : NextResponse.json({ ok: false, error: { code: "AUTH_SERVICE_UNAVAILABLE", message: "Your browser session was cleared, but revocation could not be confirmed. Try again later." } }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });

  const secure = process.env.NODE_ENV === "production";
  response.cookies.set(SESSION_COOKIE_NAME, "", { ...sessionCookieOptions(secure, 0), expires: new Date(0) });
  return response;
}
