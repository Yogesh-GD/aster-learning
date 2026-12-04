import { NextRequest } from "next/server";
import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthConfig, getAuthStoreConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

const schema = z.object({ requestId: z.uuid() });

export async function GET() {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || status.participant !== "A") return authErrorResponse("PAIRING_APPROVER_REQUIRED", "Only Participant A can approve a second device.", 403);
  try {
    const requests = await new SupabaseAuthStore(getAuthStoreConfig()).listPendingPairingRequests(new Date());
    return authSuccessResponse({ ok: true, requests: requests.map(({ id, label, created_at, expires_at }) => ({ id, label, createdAt: created_at, expiresAt: expires_at })) });
  } catch {
    return authErrorResponse("PAIRING_UNAVAILABLE", "Pairing requests are temporarily unavailable.", 503);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || status.participant !== "A") return authErrorResponse("PAIRING_APPROVER_REQUIRED", "Only Participant A can approve a second device.", 403);
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return authErrorResponse("PAIRING_INVALID", "The pairing request is invalid.", 400);
  try {
    const config = getAuthConfig();
    const store = new SupabaseAuthStore(config);
    const attempt = await consumeScopedAttempt(request, config, store, "pairing-approve", 10, 900, 900);
    if (!attempt.allowed) return authErrorResponse("PAIRING_RATE_LIMITED", "Too many pairing approvals. Try again later.", 429, { "Retry-After": String(Math.max(1, attempt.retryAfterSeconds)) });
    const candidate = (await store.listPendingPairingRequests(new Date())).find((item) => item.id === body.data.requestId);
    if (!candidate) return authErrorResponse("PAIRING_INVALID", "That pairing request expired or was already handled.", 409);
    const result = (await store.confirmPairing(candidate.session_id, candidate.id, status.sessionId, new Date()))[0];
    if (!result?.device_id || result.participant !== "B") return authErrorResponse("PAIRING_INVALID", "This device could not be paired.", 409);
    logAuthEvent("DEVICE_PAIRING_CONFIRMED");
    return authSuccessResponse({ ok: true, participant: "B" });
  } catch {
    logAuthEvent("DEVICE_PAIRING_REJECTED", "warn");
    return authErrorResponse("PAIRING_UNAVAILABLE", "This pairing request could not be approved.", 503);
  }
}
