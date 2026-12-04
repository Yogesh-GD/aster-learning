import "server-only";
import { cookies } from "next/headers";
import { getAuthStoreConfig } from "@/server/auth/config";
import { AuthConfigurationError } from "@/server/auth/errors";
import { hashDeviceCredential, hashSessionToken, SESSION_COOKIE_NAME, DEVICE_COOKIE_NAME } from "@/server/auth/crypto";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

export type SessionStatus =
  | { state: "authenticated"; expiresAt: string; sessionId: string; deviceId: string | null; participant: "A" | "B" | null }
  | { state: "device-unauthorized" }
  | { state: "unauthenticated" }
  | { state: "unavailable" };

export async function validateSessionToken(token: string | undefined, deviceCredential?: string): Promise<SessionStatus> {
  if (!token) return { state: "unauthenticated" };
  try {
    const config = getAuthStoreConfig();
    const store = new SupabaseAuthStore(config);
    const result = await store.findSession(hashSessionToken(token), new Date());
    if (!result || result.state === "revoked") {
      if (result?.state === "revoked") logAuthEvent("AUTH_SESSION_REVOKED", "warn");
      return { state: "unauthenticated" };
    }
    if (result.state === "expired") {
      logAuthEvent("AUTH_SESSION_EXPIRED", "info");
      return { state: "unauthenticated" };
    }
    let participant: "A" | "B" | null = null;
    if (result.deviceId) {
      if (!deviceCredential) return { state: "device-unauthorized" };
      const device = await store.findDevice(hashDeviceCredential(deviceCredential), new Date());
      if (!device || device.id !== result.deviceId) {
        logAuthEvent("DEVICE_UNAUTHORIZED", "warn");
        return { state: "device-unauthorized" };
      }
      participant = device.participant;
    }
    return { state: "authenticated", expiresAt: result.expiresAt, sessionId: result.sessionId, deviceId: result.deviceId, participant };
  } catch (error) {
    logAuthEvent(error instanceof AuthConfigurationError ? "AUTH_CONFIGURATION_ERROR" : "AUTH_SESSION_LOOKUP_FAILED", "error");
    return { state: "unavailable" };
  }
}

export async function getCurrentSession(): Promise<SessionStatus> {
  const cookieStore = await cookies();
  return validateSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value, cookieStore.get(DEVICE_COOKIE_NAME)?.value);
}

export async function revokeCurrentSession(token: string | undefined, deviceCredential?: string) {
  if (!token) return { ok: true as const };
  const validation = await validateSessionToken(token, deviceCredential);
  if (validation.state === "unavailable") return { ok: false as const };
  if (validation.state === "unauthenticated" || validation.state === "device-unauthorized") return { ok: true as const };
  try {
    const config = getAuthStoreConfig();
    const store = new SupabaseAuthStore(config);
    await store.revokeSession(hashSessionToken(token), new Date());
    logAuthEvent("AUTH_LOGOUT_SUCCESS");
    logAuthEvent("AUTH_SESSION_REVOKED");
    return { ok: true as const };
  } catch (error) {
    logAuthEvent(error instanceof AuthConfigurationError ? "AUTH_CONFIGURATION_ERROR" : "AUTH_STORAGE_ERROR", "error");
    return { ok: false as const };
  }
}

