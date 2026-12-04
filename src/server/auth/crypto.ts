import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE_NAME = "aster_private_session";
export const DEVICE_COOKIE_NAME = "aster_paired_device";
export const SESSION_TOKEN_BYTES = 32;

export function generateSessionToken() {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateDeviceCredential() {
  return randomBytes(32).toString("base64url");
}

export function hashDeviceCredential(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function sessionCookieOptions(secure: boolean, maxAge: number) {
  return {
    httpOnly: true as const,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export function isSessionActive(session: { expiresAt: string; revokedAt: string | null }, now = Date.now()) {
  return session.revokedAt === null && Date.parse(session.expiresAt) > now;
}

export function safeInquiryRedirect(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/inquiry";
  try {
    const redirect = new URL(value, "https://aster.invalid");
    if (redirect.origin !== "https://aster.invalid" || (redirect.pathname !== "/inquiry" && !redirect.pathname.startsWith("/inquiry/")) || redirect.pathname === "/inquiry/access") return "/inquiry";
    return `${redirect.pathname}${redirect.search}${redirect.hash}`;
  } catch {
    return "/inquiry";
  }
}
