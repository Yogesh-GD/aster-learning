import "server-only";
import { getServerEnv } from "@/lib/env";
import { AuthConfigurationError } from "@/server/auth/errors";

const ARGON2ID_HASH = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/;

export type AuthConfig = {
  appUrl?: string;
  supabaseUrl: string;
  serviceRoleKey: string;
  passwordHash: string;
  sessionTtlSeconds: number;
  rateLimitMaxAttempts: number;
  rateLimitWindowSeconds: number;
  rateLimitBlockSeconds: number;
  secureCookies: boolean;
};

export type AuthStoreConfig = Pick<AuthConfig, "supabaseUrl" | "serviceRoleKey">;

export function getAuthStoreConfig(): AuthStoreConfig {
  const env = getServerEnv();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) throw new AuthConfigurationError();
  return { supabaseUrl: supabaseUrl.replace(/\/$/, ""), serviceRoleKey };
}

export function getAuthConfig(): AuthConfig {
  const env = getServerEnv();
  const passwordHash = env.SHARED_PASSWORD_HASH?.trim();
  const hashMatch = passwordHash ? ARGON2ID_HASH.exec(passwordHash) : null;
  if (!passwordHash || !hashMatch || Number(hashMatch[1]) < 19_456 || Number(hashMatch[1]) > 262_144 || Number(hashMatch[2]) < 2 || Number(hashMatch[2]) > 10 || Number(hashMatch[3]) < 1 || Number(hashMatch[3]) > 4) throw new AuthConfigurationError();
  const storeConfig = getAuthStoreConfig();
  if (env.NODE_ENV === "production" && !env.NEXT_PUBLIC_APP_URL) throw new AuthConfigurationError();

  return {
    appUrl: env.NEXT_PUBLIC_APP_URL,
    ...storeConfig,
    passwordHash,
    sessionTtlSeconds: env.AUTH_SESSION_TTL_SECONDS,
    rateLimitMaxAttempts: env.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
    rateLimitWindowSeconds: env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
    rateLimitBlockSeconds: env.AUTH_RATE_LIMIT_BLOCK_SECONDS,
    secureCookies: env.NODE_ENV === "production",
  };
}
