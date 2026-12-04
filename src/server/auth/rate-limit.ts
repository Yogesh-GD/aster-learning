import "server-only";
import { createHmac } from "node:crypto";
import type { AuthConfig } from "@/server/auth/config";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

function clientAddress(request: Request) {
  const trustedAddress = request.headers.get("x-real-ip")?.trim();
  if (trustedAddress && trustedAddress.length <= 128) return trustedAddress;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded && forwarded.length <= 128) return forwarded;
  return "unknown";
}

export function hashRateLimitKey(request: Request, serviceRoleKey: string) {
  return createHmac("sha256", serviceRoleKey).update(`auth-login:${clientAddress(request)}`).digest("hex");
}

export async function consumeScopedAttempt(request: Request, config: AuthConfig, store: SupabaseAuthStore, scope: string, maxAttempts: number, windowSeconds: number, blockSeconds: number) {
  const keyHash = createHmac("sha256", config.serviceRoleKey).update(`${scope}:${clientAddress(request)}`).digest("hex");
  const result = await store.consumeRateLimit(keyHash, new Date(), maxAttempts, windowSeconds, blockSeconds);
  if (!result.allowed) logAuthEvent("AUTH_RATE_LIMITED", "warn");
  return { ...result, keyHash };
}

export async function consumeLoginAttempt(request: Request, config: AuthConfig, store: SupabaseAuthStore) {
  const keyHash = hashRateLimitKey(request, config.serviceRoleKey);
  const result = await store.consumeRateLimit(keyHash, new Date(), config.rateLimitMaxAttempts, config.rateLimitWindowSeconds, config.rateLimitBlockSeconds);
  if (!result.allowed) logAuthEvent("AUTH_RATE_LIMITED", "warn");
  return { ...result, keyHash };
}

export async function clearLoginAttempts(keyHash: string, store: SupabaseAuthStore) {
  try {
    await store.resetRateLimit(keyHash);
  } catch {
    logAuthEvent("AUTH_STORAGE_ERROR", "error");
  }
}
