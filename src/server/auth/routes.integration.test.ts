import argon2 from "argon2";
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as session } from "@/app/api/auth/session/route";
import { hashDeviceCredential, hashSessionToken, SESSION_COOKIE_NAME, DEVICE_COOKIE_NAME } from "@/server/auth/crypto";

const testPassword = "phase-three-test-password";
const testServiceKey = "test-only-service-role-key";
let testPasswordHash = "";
let sessionRows: Map<string, { id: string; token_hash: string; device_id: string | null; created_at: string; expires_at: string; revoked_at: string | null; last_seen_at: string }>;
let deviceRows: Map<string, { id: string; participant: "A" | "B"; revoked_at: string | null; last_seen_at: string }>;
let rateAllowed = true;
let rateRetrySeconds = 0;
let rateCount = 0;
let fetchMock: ReturnType<typeof vi.fn>;

function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}

function postLogin(password: string, origin = "http://localhost:3000") {
  return new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
}

beforeAll(async () => {
  testPasswordHash = await argon2.hash(testPassword, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1, hashLength: 32 });
});

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://auth-test.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", testServiceKey);
  vi.stubEnv("SHARED_PASSWORD_HASH", testPasswordHash);
  vi.stubEnv("AUTH_SESSION_TTL_SECONDS", "14400");
  vi.stubEnv("AUTH_RATE_LIMIT_MAX_ATTEMPTS", "5");
  vi.stubEnv("AUTH_RATE_LIMIT_WINDOW_SECONDS", "900");
  vi.stubEnv("AUTH_RATE_LIMIT_BLOCK_SECONDS", "900");

  sessionRows = new Map();
  deviceRows = new Map();
  rateAllowed = true;
  rateRetrySeconds = 0;
  rateCount = 0;
  fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.pathname.endsWith("/rpc/consume_auth_login_attempt")) {
      rateCount += 1;
      return json([{ allowed: rateAllowed, retry_after_seconds: rateRetrySeconds }]);
    }
    if (url.pathname.endsWith("/rpc/reset_auth_login_attempt")) {
      rateCount = 0;
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith("/private_sessions") && method === "DELETE") {
      const before = url.searchParams.get("expires_at")?.slice(3) ?? "";
      for (const [key, row] of sessionRows) if (row.expires_at < before) sessionRows.delete(key);
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith("/private_sessions") && method === "POST") {
      const body = JSON.parse(String(init?.body)) as { token_hash: string; device_id: string | null; created_at: string; expires_at: string; last_seen_at: string };
      sessionRows.set(body.token_hash, { id: crypto.randomUUID(), ...body, revoked_at: null });
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith("/private_sessions") && method === "GET") {
      const hash = url.searchParams.get("token_hash")?.slice(3);
      const row = hash ? sessionRows.get(hash) : undefined;
      return json(row ? [{ id: row.id, expires_at: row.expires_at, revoked_at: row.revoked_at, device_id: row.device_id }] : []);
    }
    if (url.pathname.endsWith("/private_sessions") && method === "PATCH") {
      const hash = url.searchParams.get("token_hash")?.slice(3);
      const row = hash ? sessionRows.get(hash) : undefined;
      if (row) Object.assign(row, JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith("/paired_devices") && method === "GET") {
      const hash = url.searchParams.get("credential_hash")?.slice(3);
      const row = hash ? deviceRows.get(hash) : undefined;
      return json(row ? [row] : []);
    }
    if (url.pathname.endsWith("/paired_devices") && method === "PATCH") {
      const id = url.searchParams.get("id")?.slice(3);
      const row = [...deviceRows.values()].find((device) => device.id === id);
      if (row) Object.assign(row, JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }
    return json({ message: "Unexpected test database request" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});

describe("private authentication API integration", () => {
  it("creates a hashed session after password verification and supports read, logout, and revocation", async () => {
    const response = await login(postLogin(testPassword));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, authenticated: true });
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=lax");
    expect(setCookie).toContain("Path=/");
    const token = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))?.[1];
    expect(token).toBeTruthy();
    expect(token).not.toMatch(/[^A-Za-z0-9_-]/);
    expect(sessionRows.has(hashSessionToken(token!))).toBe(true);
    expect(sessionRows.has(token!)).toBe(false);

    const sessionResponse = await session(new NextRequest("http://localhost:3000/api/auth/session", { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } }));
    expect(await sessionResponse.json()).toMatchObject({ ok: true, authenticated: true, paired: false, participant: null });

    const logoutResponse = await logout(new NextRequest("http://localhost:3000/api/auth/logout", { method: "POST", headers: { origin: "http://localhost:3000", cookie: `${SESSION_COOKIE_NAME}=${token}` } }));
    expect(logoutResponse.status).toBe(200);
    expect(logoutResponse.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(sessionRows.get(hashSessionToken(token!))?.revoked_at).not.toBeNull();

    const afterLogout = await session(new NextRequest("http://localhost:3000/api/auth/session", { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } }));
    expect(await afterLogout.json()).toEqual({ ok: true, authenticated: false });
  });

  it("reuses the same paired identity on a later login without trusting a browser participant claim", async () => {
    const deviceCredential = "test-only-paired-device-credential";
    const credentialHash = hashDeviceCredential(deviceCredential);
    deviceRows.set(credentialHash, { id: "e0401145-166d-48d5-a2de-3640f54ac5fc", participant: "A", revoked_at: null, last_seen_at: new Date().toISOString() });
    const response = await login(new Request("http://localhost:3000/api/auth/login", { method: "POST", headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", Cookie: `${DEVICE_COOKIE_NAME}=${deviceCredential}; participant=B` }, body: JSON.stringify({ password: testPassword }) }));
    expect(response.status).toBe(200);
    const sessionToken = response.headers.get("set-cookie")?.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))?.[1];
    expect(sessionToken).toBeTruthy();
    const created = sessionRows.get(hashSessionToken(sessionToken!));
    expect(created?.device_id).toBe("e0401145-166d-48d5-a2de-3640f54ac5fc");
    const sessionResponse = await session(new NextRequest("http://localhost:3000/api/auth/session", { headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}; ${DEVICE_COOKIE_NAME}=${deviceCredential}` } }));
    expect(await sessionResponse.json()).toMatchObject({ authenticated: true, paired: true, participant: "A" });
    const logoutResponse = await logout(new NextRequest("http://localhost:3000/api/auth/logout", { method: "POST", headers: { Origin: "http://localhost:3000", Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}; ${DEVICE_COOKIE_NAME}=${deviceCredential}` } }));
    expect(logoutResponse.headers.get("set-cookie")).not.toContain(`${DEVICE_COOKIE_NAME}=`);
    expect(deviceRows.get(credentialHash)?.revoked_at).toBeNull();
    const nextLogin = await login(new Request("http://localhost:3000/api/auth/login", { method: "POST", headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", Cookie: `${DEVICE_COOKIE_NAME}=${deviceCredential}` }, body: JSON.stringify({ password: testPassword }) }));
    const nextToken = nextLogin.headers.get("set-cookie")?.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))?.[1];
    const refreshed = await session(new NextRequest("http://localhost:3000/api/auth/session", { headers: { cookie: `${SESSION_COOKIE_NAME}=${nextToken}; ${DEVICE_COOKIE_NAME}=${deviceCredential}` } }));
    expect(await refreshed.json()).toMatchObject({ authenticated: true, paired: true, participant: "A" });
  });

  it("rejects an incorrect password without creating a session", async () => {
    const response = await login(postLogin("incorrect-test-password"));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ ok: false, error: { code: "AUTH_INVALID_CREDENTIALS" } });
    expect(sessionRows.size).toBe(0);
  });

  it("rejects malformed requests and cross-origin login attempts before database access", async () => {
    const badOrigin = await login(postLogin(testPassword, "https://outside.invalid"));
    expect(badOrigin.status).toBe(403);
    const badBody = await login(new Request("http://localhost:3000/api/auth/login", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: "{}" }));
    expect(badBody.status).toBe(400);
    const oversizedBody = await login(new Request("http://localhost:3000/api/auth/login", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ password: "x".repeat(3_000) }) }));
    expect(oversizedBody.status).toBe(413);
    expect(rateCount).toBe(0);
  });

  it("rejects cross-origin logout without revoking or clearing a session cookie", async () => {
    const token = "test-only-session-token";
    const tokenHash = hashSessionToken(token);
    sessionRows.set(tokenHash, { id: crypto.randomUUID(), token_hash: tokenHash, device_id: null, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 60_000).toISOString(), revoked_at: null, last_seen_at: new Date().toISOString() });
    const response = await logout(new NextRequest("http://localhost:3000/api/auth/logout", { method: "POST", headers: { origin: "https://outside.invalid", cookie: `${SESSION_COOKIE_NAME}=${token}` } }));
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(sessionRows.get(tokenHash)?.revoked_at).toBeNull();
  });

  it("returns a bounded retry response when the shared rate limiter blocks an address", async () => {
    rateAllowed = false;
    rateRetrySeconds = 120;
    const response = await login(postLogin(testPassword));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("120");
    expect(sessionRows.size).toBe(0);
  });

  it("fails closed with a safe configuration error if the password hash is missing", async () => {
    vi.stubEnv("SHARED_PASSWORD_HASH", "");
    const response = await login(postLogin(testPassword));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: { code: "AUTH_NOT_CONFIGURED" } });
    expect(rateCount).toBe(0);
  });

  it("fails closed when the configured hash is not a usable Argon2id hash", async () => {
    vi.stubEnv("SHARED_PASSWORD_HASH", "$2b$not-an-argon-hash");
    const response = await login(postLogin(testPassword));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: { code: "AUTH_NOT_CONFIGURED" } });
    expect(rateCount).toBe(0);
  });

  it("rejects expired sessions and omits authentication secrets from response bodies", async () => {
    const token = "test-only-session-token";
    const tokenHash = hashSessionToken(token);
    sessionRows.set(tokenHash, { id: crypto.randomUUID(), token_hash: tokenHash, device_id: null, created_at: new Date(Date.now() - 20_000).toISOString(), expires_at: new Date(Date.now() - 1_000).toISOString(), revoked_at: null, last_seen_at: new Date().toISOString() });
    const response = await session(new NextRequest("http://localhost:3000/api/auth/session", { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } }));
    const body = await response.text();
    expect(body).toBe('{"ok":true,"authenticated":false}');
    expect(body).not.toContain(testPasswordHash);
    expect(body).not.toContain(testServiceKey);
  });
});
