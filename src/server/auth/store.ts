import "server-only";
import type { AuthConfig } from "@/server/auth/config";
import { AuthStoreError } from "@/server/auth/errors";
import { logAuthEvent } from "@/server/auth/logger";

type SessionRow = { id: string; expires_at: string; revoked_at: string | null; device_id: string | null };
type DeviceRow = { id: string; participant: "A" | "B"; revoked_at: string | null; last_seen_at: string };
type RateLimitRow = { allowed: boolean; retry_after_seconds: number };
type RateLimitResult = { allowed: boolean; retryAfterSeconds: number };
export type SessionLookup = { state: "active" | "expired" | "revoked"; expiresAt: string; sessionId: string; deviceId: string | null } | null;
export type EncryptedPushSubscription = { ciphertext: string; iv: string; tag: string; expiresAt: string | null };
const safeSupabaseCode = (value: unknown): value is string => typeof value === "string" && (/^[0-9A-Z]{5}$/.test(value) || /^PGRST[0-9]{3}$/.test(value));

export class SupabaseAuthStore {
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;

  constructor(config: Pick<AuthConfig, "supabaseUrl" | "serviceRoleKey">, private readonly fetcher: typeof fetch = fetch) {
    this.baseUrl = config.supabaseUrl;
    this.serviceRoleKey = config.serviceRoleKey;
  }

  private operationName(path: string, method: string) {
    const resource = path.split("?", 1)[0];
    return `${method.toUpperCase()} ${resource.startsWith("rpc/") ? `rpc.${resource.slice(4)}` : resource}`;
  }

  private logStorageFailure(error: AuthStoreError) {
    logAuthEvent("AUTH_STORAGE_ERROR", "error", {
      stage: "supabase-rest",
      operation: error.operation,
      httpStatus: error.httpStatus,
      errorCode: error.supabaseCode ?? error.code,
      retryable: error.retryable,
    });
  }

  private storageFailure(operation: string, cause?: unknown) {
    const error = new AuthStoreError("STORAGE_UNAVAILABLE", { operation, cause });
    this.logStorageFailure(error);
    return error;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const method = init.method ?? "GET";
    const operation = this.operationName(path, method);
    try {
      const response = await this.fetcher(`${this.baseUrl}/rest/v1/${path}`, {
        ...init,
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
        headers: {
          apikey: this.serviceRoleKey,
          ...(!this.serviceRoleKey.startsWith("sb_") && { Authorization: `Bearer ${this.serviceRoleKey}` }),
          "Content-Type": "application/json",
          ...(init.headers as Record<string, string> | undefined),
        },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { message?: string } | null;
        const allowedCodes = new Set(["SESSION_INVALID", "PAIRING_INVALID", "SESSION_ALREADY_PAIRED", "PAIRING_SLOTS_FULL", "APPROVAL_REQUIRED", "DEVICE_INVALID", "CALL_INVALID", "CALL_UNAUTHORIZED", "CALL_TRANSITION_INVALID", "PRESENCE_STATE_INVALID"]);
        const code = typeof body?.message === "string" && allowedCodes.has(body.message) ? body.message : "STORAGE_UNAVAILABLE";
        const responseBody = body as ({ code?: unknown } | null);
        const supabaseCode = safeSupabaseCode(responseBody?.code) ? responseBody.code : undefined;
        const error = new AuthStoreError(code, { operation, httpStatus: response.status, supabaseCode, retryable: response.status === 429 || response.status >= 500 });
        this.logStorageFailure(error);
        throw error;
      }
      if (response.status === 204) return undefined as T;
      const responseBody = await response.text();
      if (responseBody.trim() === "") return undefined as T;
      return JSON.parse(responseBody) as T;
    } catch (cause) {
      if (cause instanceof AuthStoreError) throw cause;
      throw this.storageFailure(operation, cause);
    }
  }

  async consumeRateLimit(keyHash: string, now: Date, maxAttempts: number, windowSeconds: number, blockSeconds: number): Promise<RateLimitResult> {
    const rows = await this.request<RateLimitRow[]>("rpc/consume_auth_login_attempt", {
      method: "POST",
      body: JSON.stringify({ p_key_hash: keyHash, p_now: now.toISOString(), p_max_attempts: maxAttempts, p_window_seconds: windowSeconds, p_block_seconds: blockSeconds }),
    });
    const result = rows[0];
    if (!result || typeof result.allowed !== "boolean") throw this.storageFailure("rpc.consume_auth_login_attempt");
    return { allowed: result.allowed, retryAfterSeconds: Math.max(0, result.retry_after_seconds ?? 0) };
  }

  async resetRateLimit(keyHash: string) {
    await this.request<undefined>("rpc/reset_auth_login_attempt", { method: "POST", body: JSON.stringify({ p_key_hash: keyHash }) });
  }

  async createSession(tokenHash: string, now: Date, expiresAt: Date, deviceId: string | null = null) {
    const expired = new URLSearchParams({ expires_at: `lt.${now.toISOString()}` });
    await this.request<undefined>(`private_sessions?${expired.toString()}`, { method: "DELETE" });
    await this.request<undefined>("private_sessions", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ token_hash: tokenHash, device_id: deviceId, created_at: now.toISOString(), last_seen_at: now.toISOString(), expires_at: expiresAt.toISOString() }),
    });
  }

  async findSession(tokenHash: string, now: Date): Promise<SessionLookup> {
    const query = new URLSearchParams({
      token_hash: `eq.${tokenHash}`,
      select: "id,expires_at,revoked_at,device_id",
      limit: "1",
    });
    const rows = await this.request<SessionRow[]>(`private_sessions?${query.toString()}`);
    const row = rows[0];
    if (!row) return null;
    if (row.revoked_at !== null) return { state: "revoked", expiresAt: row.expires_at, sessionId: row.id, deviceId: row.device_id };
    if (Date.parse(row.expires_at) <= now.getTime()) return { state: "expired", expiresAt: row.expires_at, sessionId: row.id, deviceId: row.device_id };

    const update = new URLSearchParams({
      token_hash: `eq.${tokenHash}`,
      expires_at: `gt.${now.toISOString()}`,
      revoked_at: "is.null",
    });
    await this.request<undefined>(`private_sessions?${update.toString()}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ last_seen_at: now.toISOString() }),
    });
    return { state: "active", expiresAt: row.expires_at, sessionId: row.id, deviceId: row.device_id };
  }

  async sessionIsActive(sessionId: string, deviceId: string, now: Date) {
    const query = new URLSearchParams({ id: `eq.${sessionId}`, device_id: `eq.${deviceId}`, revoked_at: "is.null", expires_at: `gt.${now.toISOString()}`, select: "id", limit: "1" });
    const rows = await this.request<{ id: string }[]>(`private_sessions?${query.toString()}`);
    if (!rows[0]) return false;
    const device = new URLSearchParams({ id: `eq.${deviceId}`, revoked_at: "is.null", select: "participant", limit: "1" });
    const deviceRows = await this.request<{ participant: "A" | "B" }[]>(`paired_devices?${device.toString()}`);
    return deviceRows[0]?.participant ?? false;
  }

  async findDevice(credentialHash: string, now: Date): Promise<DeviceRow | null> {
    const query = new URLSearchParams({ credential_hash: `eq.${credentialHash}`, select: "id,participant,revoked_at,last_seen_at", limit: "1" });
    const rows = await this.request<DeviceRow[]>(`paired_devices?${query.toString()}`);
    const row = rows[0];
    if (!row || row.revoked_at) return null;
    const update = new URLSearchParams({ id: `eq.${row.id}`, revoked_at: "is.null" });
    await this.request<undefined>(`paired_devices?${update.toString()}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_seen_at: now.toISOString() }) });
    return row;
  }

  async createPairingRequest(sessionId: string, credentialHash: string, label: string, now: Date) {
    await this.request<undefined>(`device_pairing_requests?session_id=eq.${encodeURIComponent(sessionId)}&state=eq.pending`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ state: "expired" }) });
    const rows = await this.request<{ id: string }[]>("device_pairing_requests?select=id", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ session_id: sessionId, credential_hash: credentialHash, label, state: "pending", created_at: now.toISOString(), expires_at: new Date(now.getTime() + 5 * 60_000).toISOString() }) });
    if (!rows[0]?.id) throw this.storageFailure("POST device_pairing_requests");
    return rows[0].id;
  }

  async confirmPairing(sessionId: string, requestId: string, approverSessionId: string | null, now: Date) {
    return this.request<{ device_id: string; participant: "A" | "B" }[]>("rpc/confirm_device_pairing", { method: "POST", body: JSON.stringify({ p_session_id: sessionId, p_request_id: requestId, p_approver_session_id: approverSessionId, p_now: now.toISOString() }) });
  }

  async revokeDevice(deviceId: string, now: Date) {
    const rows = await this.request<boolean[]>("rpc/revoke_paired_device", { method: "POST", body: JSON.stringify({ p_device_id: deviceId, p_now: now.toISOString() }) });
    return rows[0] === true;
  }

  async getPairingRequest(sessionId: string, requestId: string, now: Date) {
    const query = new URLSearchParams({ id: `eq.${requestId}`, session_id: `eq.${sessionId}`, select: "id,state,expires_at,confirmed_device_id", limit: "1" });
    const rows = await this.request<{ id: string; state: string; expires_at: string; confirmed_device_id: string | null }[]>(`device_pairing_requests?${query.toString()}`);
    const row = rows[0];
    if (!row) return null;
    if (row.state === "pending" && Date.parse(row.expires_at) <= now.getTime()) {
      await this.request<undefined>(`device_pairing_requests?id=eq.${encodeURIComponent(row.id)}&state=eq.pending`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ state: "expired" }) });
      return { ...row, state: "expired" };
    }
    return row;
  }

  async pairingCredentialMatches(sessionId: string, requestId: string, credentialHash: string) {
    const query = new URLSearchParams({ id: `eq.${requestId}`, session_id: `eq.${sessionId}`, credential_hash: `eq.${credentialHash}`, state: "eq.pending", select: "id", limit: "1" });
    const rows = await this.request<{ id: string }[]>(`device_pairing_requests?${query.toString()}`);
    return rows.length === 1;
  }

  async cancelPairingRequest(sessionId: string, requestId: string) {
    const query = new URLSearchParams({ id: `eq.${requestId}`, session_id: `eq.${sessionId}`, state: "eq.pending" });
    await this.request<undefined>(`device_pairing_requests?${query.toString()}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ state: "rejected" }) });
  }

  async listPendingPairingRequests(now: Date) {
    const query = new URLSearchParams({ state: "eq.pending", expires_at: `gt.${now.toISOString()}`, select: "id,session_id,label,created_at,expires_at", order: "created_at.asc" });
    return this.request<{ id: string; session_id: string; label: string; created_at: string; expires_at: string }[]>(`device_pairing_requests?${query.toString()}`);
  }

  async listDevices() {
    return this.request<{ id: string; participant: "A" | "B"; label: string; created_at: string; last_seen_at: string; revoked_at: string | null }[]>("paired_devices?select=id,participant,label,created_at,last_seen_at,revoked_at&order=participant.asc,created_at.asc");
  }

  async transitionCall(sessionId: string, callId: string | null, action: string, now: Date) {
    return this.request<{ call_id: string; caller: "A" | "B"; callee: "A" | "B"; state: string; expires_at: string }[]>("rpc/transition_call_state", { method: "POST", body: JSON.stringify({ p_session_id: sessionId, p_call_id: callId, p_action: action, p_now: now.toISOString() }) });
  }

  async currentCall(now: Date) {
    const query = new URLSearchParams({ created_at: `gt.${new Date(now.getTime() - 24 * 60 * 60_000).toISOString()}`, select: "id,caller,callee,state,created_at,expires_at,updated_at", order: "created_at.desc", limit: "1" });
    const rows = await this.request<{ id: string; caller: "A" | "B"; callee: "A" | "B"; state: string; created_at: string; expires_at: string; updated_at: string }[]>(`call_sessions?${query.toString()}`);
    return rows[0] ?? null;
  }

  async lastSuccessfulCall() {
    const query = new URLSearchParams({ connected_at: "not.is.null", select: "id,connected_at", order: "connected_at.desc", limit: "1" });
    const rows = await this.request<{ id: string; connected_at: string }[]>(`call_sessions?${query.toString()}`);
    return rows[0] ?? null;
  }

  async cleanupCallSessions(now: Date) {
    return this.request<number>("rpc/cleanup_call_sessions", { method: "POST", body: JSON.stringify({ p_now: now.toISOString() }) });
  }

  async setParticipantPresence(sessionId: string, state: "available" | "away" | "connecting", now: Date) {
    const result = await this.request<string>("rpc/set_participant_presence", { method: "POST", body: JSON.stringify({ p_session_id: sessionId, p_state: state, p_now: now.toISOString() }) });
    if (!result) throw this.storageFailure("POST rpc.set_participant_presence");
    return result;
  }

  async listPresence() {
    const query = new URLSearchParams({ select: "device_id,state,session_id,updated_at", order: "updated_at.desc" });
    return this.request<{ device_id: string; state: string; session_id: string; updated_at: string }[]>(`participant_presence?${query.toString()}`);
  }

  async revokeSession(tokenHash: string, now: Date) {
    const query = new URLSearchParams({ token_hash: `eq.${tokenHash}`, revoked_at: "is.null" });
    await this.request<undefined>(`private_sessions?${query.toString()}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ revoked_at: now.toISOString() }),
    });
  }

  async registerPushSubscription(sessionId: string, endpointHash: string, encrypted: EncryptedPushSubscription, now: Date) {
    return this.request<boolean[]>("rpc/register_push_subscription", { method: "POST", body: JSON.stringify({ p_session_id: sessionId, p_endpoint_hash: endpointHash, p_ciphertext: encrypted.ciphertext, p_iv: encrypted.iv, p_tag: encrypted.tag, p_expires_at: encrypted.expiresAt, p_now: now.toISOString() }) });
  }

  async deletePushSubscription(sessionId: string, now: Date) {
    return this.request<number[]>("rpc/delete_push_subscription", { method: "POST", body: JSON.stringify({ p_session_id: sessionId, p_now: now.toISOString() }) });
  }

  async reservePushDelivery(sessionId: string, callId: string, now: Date) {
    return this.request<{ delivery_id: string; device_id: string; ciphertext: string; iv: string; tag: string; endpoint_hash: string }[]>("rpc/reserve_call_push_delivery", { method: "POST", body: JSON.stringify({ p_session_id: sessionId, p_call_id: callId, p_now: now.toISOString() }) });
  }

  async cleanupPushRecords(now: Date) {
    return this.request<number>("rpc/cleanup_push_records", { method: "POST", body: JSON.stringify({ p_now: now.toISOString() }) });
  }

  async finishPushDelivery(deliveryId: string, state: "sent" | "failed", errorCode: string | null, now: Date) {
    await this.request<undefined>("rpc/finish_call_push_delivery", { method: "POST", body: JSON.stringify({ p_delivery_id: deliveryId, p_state: state, p_error_code: errorCode, p_now: now.toISOString() }) });
  }

  async removePushSubscription(endpointHash: string) {
    await this.request<undefined>(`push_subscriptions?endpoint_hash=eq.${encodeURIComponent(endpointHash)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  }

  async hasPushSubscription(deviceId: string, now: Date) {
    const query = new URLSearchParams({ device_id: `eq.${deviceId}`, revoked_at: "is.null", or: `(expires_at.is.null,expires_at.gt.${now.toISOString()})`, select: "id", limit: "1" });
    const rows = await this.request<{ id: string }[]>(`push_subscriptions?${query.toString()}`);
    return !!rows[0];
  }
}
