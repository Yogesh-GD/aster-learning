import { getAuthStoreConfig } from "@/server/auth/config";
import { SupabaseAuthStore } from "@/server/auth/store";
import { getServerEnv } from "@/lib/env";
import { authSuccessResponse } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { pushConfigured } from "@/server/push/web-push";
import { connection } from "next/server";

export async function GET() {
  await connection();
  let database: "healthy" | "unavailable" = "unavailable";
  try { await new SupabaseAuthStore(getAuthStoreConfig()).listDevices(); database = "healthy"; }
  catch { logAuthEvent("HEALTH_CHECK_FAILED", "warn", { stage: "database", errorCode: "DATABASE_UNAVAILABLE", retryable: true }); }
  const env = getServerEnv();
  const realtime = Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_JWT_SECRET);
  const push = pushConfigured();
  const status = database === "healthy" ? "healthy" : "degraded";
  return authSuccessResponse({ ok: true, status, checks: { application: "healthy", database, realtime: realtime ? "configured" : "unconfigured", push: push ? "configured" : "unconfigured" }, timestamp: new Date().toISOString() }, status === "healthy" ? 200 : 503);
}
