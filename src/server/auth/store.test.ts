import { afterEach, describe, expect, it, vi } from "vitest";
import { SupabaseAuthStore } from "./store";

function makeStore(key: string, fetcher: typeof fetch) {
  return new SupabaseAuthStore({ supabaseUrl: "https://supabase.test", serviceRoleKey: key }, fetcher);
}

describe("Supabase auth store request authentication", () => {
  afterEach(() => vi.restoreAllMocks());

  it("accepts an empty HTTP 201 response for a minimal session insert", async () => {
    const statuses: number[] = [];
    let insertPrefer: string | null = null;
    const fetcher: typeof fetch = async (_input, init) => {
      const method = init?.method ?? "GET";
      if (method === "DELETE") {
        statuses.push(204);
        return new Response(null, { status: 204 });
      }
      insertPrefer = new Headers(init?.headers).get("prefer");
      statuses.push(201);
      return new Response(null, { status: 201 });
    };

    await expect(makeStore("sb_secret_test-only-fixture", fetcher).createSession("a".repeat(64), new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T01:00:00Z"))).resolves.toBeUndefined();
    expect(statuses).toEqual([204, 201]);
    expect(insertPrefer).toBe("return=minimal");
  });

  it("accepts an empty HTTP 204 response", async () => {
    const fetcher: typeof fetch = async () => new Response(null, { status: 204 });
    await expect(makeStore("sb_secret_test-only-fixture", fetcher).listDevices()).resolves.toBeUndefined();
  });

  it("parses a successful HTTP 200 JSON response", async () => {
    const devices = [{ id: "device-1", participant: "A", label: "Phone", created_at: "2026-01-01T00:00:00Z", last_seen_at: "2026-01-01T00:00:00Z", revoked_at: null }];
    const fetcher: typeof fetch = async () => Response.json(devices);
    await expect(makeStore("sb_secret_test-only-fixture", fetcher).listDevices()).resolves.toEqual(devices);
  });

  it("keeps legacy JWT-style service keys in both headers", async () => {
    let requestHeaders = new Headers();
    const fetcher: typeof fetch = async (_input, init) => {
      requestHeaders = new Headers(init?.headers);
      return Response.json([]);
    };
    const legacyKey = "eyJhbGciOiJIUzI1NiJ9.test-only-legacy-key";
    await makeStore(legacyKey, fetcher).listDevices();
    expect(requestHeaders.get("apikey")).toBe(legacyKey);
    expect(requestHeaders.get("authorization")).toBe(`Bearer ${legacyKey}`);
  });

  it("sends a new secret API key only in apikey", async () => {
    let requestHeaders = new Headers();
    const fetcher: typeof fetch = async (_input, init) => {
      requestHeaders = new Headers(init?.headers);
      return Response.json([]);
    };
    const newSecretKey = "sb_secret_test-only-fixture";
    await makeStore(newSecretKey, fetcher).listDevices();
    expect(requestHeaders.get("apikey")).toBe(newSecretKey);
    expect(requestHeaders.has("authorization")).toBe(false);
  });

  it("preserves HTTP status and safe Supabase code without logging response details", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetcher: typeof fetch = async () => Response.json({ code: "PGRST202", message: "sensitive provider message", details: "private response details" }, { status: 404 });
    const store = makeStore("sb_secret_test-only-fixture", fetcher);
    let caught: unknown;
    try { await store.listDevices(); } catch (error) { caught = error; }
    expect(caught).toMatchObject({ name: "AuthStoreError", code: "STORAGE_UNAVAILABLE", httpStatus: 404, supabaseCode: "PGRST202", operation: "GET paired_devices", retryable: false });
    const log = String(logger.mock.calls[0]?.[0]);
    expect(log).toContain("PGRST202");
    expect(log).toContain("GET paired_devices");
    expect(log).not.toContain("sensitive provider message");
    expect(log).not.toContain("private response details");
    expect(log).not.toContain("sb_secret_test-only-fixture");
  });

  it("retains the original network exception as cause without logging it", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const original = new TypeError("fetch failed for private credential-bearing URL");
    const fetcher: typeof fetch = async () => { throw original; };
    const store = makeStore("sb_secret_test-only-fixture", fetcher);
    let caught: unknown;
    try { await store.listDevices(); } catch (error) { caught = error; }
    expect(caught).toMatchObject({ name: "AuthStoreError", operation: "GET paired_devices", retryable: true, cause: original });
    expect(String(logger.mock.calls[0]?.[0])).not.toContain(original.message);
  });
});
