import { NextRequest } from "next/server";
import { z } from "zod";
import { getDeviceRequestContext } from "@/server/auth/device";
import { getAuthConfig, getAuthStoreConfig } from "@/server/auth/config";
import { consumeScopedAttempt } from "@/server/auth/rate-limit";
import { authErrorResponse, authSuccessResponse, isSameOriginRequest } from "@/server/auth/origin";
import { logAuthEvent } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

const schema = z.object({ state: z.enum(["available", "away", "connecting"]) });

export async function GET() {
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before viewing presence.", 401);
  try {
    const store = new SupabaseAuthStore(getAuthStoreConfig());
    const now = new Date();
    const expired = await store.cleanupCallSessions(now);
    if (expired > 0) logAuthEvent("CALL_EXPIRED", "info");
    const [devices, presence, call] = await Promise.all([store.listDevices(), store.listPresence(), store.currentCall(now)]);
    const peer = devices.find((device) => device.participant !== status.participant && !device.revoked_at);
    const peerPresence = peer && presence.find((row) => row.device_id === peer.id);
    const fresh = Boolean(peerPresence && now.getTime() - Date.parse(peerPresence.updated_at) <= 60_000);
    if (peerPresence && !fresh) logAuthEvent("PRESENCE_STALE", "warn");
    const state = call && ["initiating", "ringing", "accepted", "connecting", "active"].includes(call.state) ? "busy" : fresh ? peerPresence?.state ?? "offline" : "offline";
    return authSuccessResponse({ ok: true, participant: status.participant, peer: peer ? { participant: peer.participant, state, lastSeenAt: peerPresence?.updated_at ?? null } : { participant: status.participant === "A" ? "B" : "A", state: "offline", lastSeenAt: null } });
  } catch {
    return authErrorResponse("PRESENCE_UNAVAILABLE", "Presence is temporarily unavailable.", 503);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return authErrorResponse("AUTH_ORIGIN_INVALID", "This request could not be verified.", 403);
  const { status } = await getDeviceRequestContext();
  if (status.state !== "authenticated" || !status.deviceId || !status.participant) return authErrorResponse("DEVICE_UNAUTHORIZED", "Pair this device before changing presence.", 401);
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return authErrorResponse("PRESENCE_INVALID", "Choose a valid presence state.", 400);
  try {
    const config = getAuthConfig();
    const store = new SupabaseAuthStore(config);
    const limit = await consumeScopedAttempt(request, config, store, "presence-update", 40, 60, 60);
    if (!limit.allowed) return authErrorResponse("PRESENCE_RATE_LIMITED", "Too many presence updates. Try again shortly.", 429);
    const state = await store.setParticipantPresence(status.sessionId, body.data.state, new Date());
    return authSuccessResponse({ ok: true, state });
  } catch {
    return authErrorResponse("PRESENCE_UNAVAILABLE", "Presence could not be updated.", 503);
  }
}
