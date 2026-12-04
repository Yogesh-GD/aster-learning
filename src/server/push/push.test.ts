import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptSubscription, encryptSubscription, hashPushEndpoint } from "./crypto";
import { logAuthEvent, redactLogFields } from "@/server/auth/logger";
import { SupabaseAuthStore } from "@/server/auth/store";

describe("push and diagnostic security helpers", () => {
  afterEach(() => { delete process.env.PUSH_ENCRYPTION_KEY; vi.restoreAllMocks(); });
  it("encrypts subscription data at rest and round-trips only with the configured key", () => {
    process.env.PUSH_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64url");
    const value = { endpoint: "https://push.example/sub/secret", keys: { p256dh: "a".repeat(48), auth: "b".repeat(24) } };
    const encrypted = encryptSubscription(value);
    expect(encrypted.ciphertext).not.toContain("push.example");
    expect(decryptSubscription(encrypted.ciphertext, encrypted.iv, encrypted.tag)).toEqual(value);
    expect(hashPushEndpoint(value.endpoint)).toMatch(/^[0-9a-f]{64}$/);
    expect(() => decryptSubscription(encrypted.ciphertext, encrypted.iv, "invalidtagvalue")).toThrow();
  });
  it("redacts credentials and emits structured events with correlation IDs", () => {
    expect(redactLogFields({ sessionToken: "secret", endpoint: "https://push.example/private", callId: "id" })).toEqual({ sessionToken: "[REDACTED]", endpoint: "[REDACTED]", callId: "id" });
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    logAuthEvent("PUSH_DELIVERY_SENT", "info", { callId: "00000000-0000-4000-8000-000000000000", participant: "B", stage: "test" });
    const record = JSON.parse(String(info.mock.calls[0][0]));
    expect(record).toMatchObject({ category: "push", event: "PUSH_DELIVERY_SENT", participant: "B", stage: "test" });
    expect(record.correlationId).toMatch(/^[0-9a-f-]{36}$/i);
  });
  it("invokes retention cleanup through the privileged database RPC", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => { void input; void init; return new Response("3", { status: 200 }); });
    const store = new SupabaseAuthStore({ supabaseUrl: "https://db.example", serviceRoleKey: "test-key" }, fetcher as typeof fetch);
    const now = new Date("2026-12-04T00:00:00.000Z");
    await expect(store.cleanupPushRecords(now)).resolves.toBe(3);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toContain("rpc/cleanup_push_records");
    expect(JSON.parse(String(init?.body))).toEqual({ p_now: now.toISOString() });
  });
});
