import argon2 from "argon2";
import { NextResponse } from "next/server";
import { loginSchema } from "@/lib/validators/auth";
import { DEVICE_COOKIE_NAME, generateSessionToken, hashDeviceCredential, hashSessionToken, sessionCookieOptions, SESSION_COOKIE_NAME } from "@/server/auth/crypto";
import { getAuthConfig } from "@/server/auth/config";
import { clearLoginAttempts, consumeLoginAttempt } from "@/server/auth/rate-limit";
import { isSameOriginRequest, authErrorResponse } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    logAuthEvent("AUTH_CSRF_REJECTED", "warn");
    return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified. Refresh the page and try again.", 403);
  }
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return authErrorResponse("AUTH_INVALID_REQUEST", "Enter the shared access password.", 400);
  }

  let body: unknown;
  try {
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > 2_048) return authErrorResponse("AUTH_INVALID_REQUEST", "The request is too large.", 413);
    const reader = request.body?.getReader();
    if (!reader) return authErrorResponse("AUTH_INVALID_REQUEST", "Enter the shared access password.", 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2_048) {
        await reader.cancel();
        return authErrorResponse("AUTH_INVALID_REQUEST", "The request is too large.", 413);
      }
      chunks.push(value);
    }
    const rawBody = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size).toString("utf8");
    body = JSON.parse(rawBody);
  } catch {
    return authErrorResponse("AUTH_INVALID_REQUEST", "Enter the shared access password.", 400);
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return authErrorResponse("AUTH_INVALID_REQUEST", "Enter the shared access password.", 400);

  let config;
  try {
    config = getAuthConfig();
  } catch {
    logAuthEvent("AUTH_CONFIGURATION_ERROR", "error");
    return authErrorResponse("AUTH_NOT_CONFIGURED", "Private access is not configured yet.", 503);
  }

  const store = new SupabaseAuthStore(config);
  let rateLimit: Awaited<ReturnType<typeof consumeLoginAttempt>>;
  try {
    rateLimit = await consumeLoginAttempt(request, config, store);
  } catch {
    logAuthEvent("AUTH_STORAGE_ERROR", "error");
    return authErrorResponse("AUTH_SERVICE_UNAVAILABLE", "Private access is temporarily unavailable. Try again later.", 503);
  }
  if (!rateLimit.allowed) {
    const retryAfter = Math.max(1, rateLimit.retryAfterSeconds);
    return authErrorResponse("AUTH_RATE_LIMITED", "Too many attempts. Wait a little and try again.", 429, { "Retry-After": String(retryAfter) });
  }

  let verified: boolean;
  try {
    verified = await argon2.verify(config.passwordHash, parsed.data.password);
  } catch {
    logAuthEvent("AUTH_CONFIGURATION_ERROR", "error");
    return authErrorResponse("AUTH_NOT_CONFIGURED", "Private access is not configured yet.", 503);
  }
  if (!verified) {
    logAuthEvent("AUTH_LOGIN_FAILED", "warn");
    return authErrorResponse("AUTH_INVALID_CREDENTIALS", "The access password could not be verified.", 401);
  }

  const token = generateSessionToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.sessionTtlSeconds * 1_000);
  try {
    const deviceCredential = request.headers.get("cookie")?.split(";").map((entry) => entry.trim()).find((entry) => entry.startsWith(`${DEVICE_COOKIE_NAME}=`))?.slice(DEVICE_COOKIE_NAME.length + 1);
    const device = deviceCredential ? await store.findDevice(hashDeviceCredential(deviceCredential), now) : null;
    await store.createSession(hashSessionToken(token), now, expiresAt, device?.id ?? null);
  } catch {
    logAuthEvent("AUTH_STORAGE_ERROR", "error");
    return authErrorResponse("AUTH_SERVICE_UNAVAILABLE", "Private access is temporarily unavailable. Try again later.", 503);
  }

  await clearLoginAttempts(rateLimit.keyHash, store);
  logAuthEvent("AUTH_LOGIN_SUCCESS");
  logAuthEvent("AUTH_SESSION_CREATED");
  const response = NextResponse.json({ ok: true, authenticated: true }, { headers: { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  response.cookies.set(SESSION_COOKIE_NAME, token, { ...sessionCookieOptions(config.secureCookies, config.sessionTtlSeconds), expires: expiresAt });
  return response;
}
