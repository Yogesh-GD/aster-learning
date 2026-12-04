import { describe, expect, it } from "vitest";
import { generateSessionToken, hashSessionToken, isSessionActive, safeInquiryRedirect, sessionCookieOptions } from "@/server/auth/crypto";

describe("private session primitives", () => {
  it("generates unique opaque tokens and stores only a SHA-256 digest", () => {
    const first = generateSessionToken();
    const second = generateSessionToken();
    const digest = hashSessionToken(first);
    expect(first).toHaveLength(43);
    expect(first).not.toBe(second);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toContain(first);
  });

  it("accepts only active, unrevoked sessions", () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();
    expect(isSessionActive({ expiresAt: future, revokedAt: null })).toBe(true);
    expect(isSessionActive({ expiresAt: past, revokedAt: null })).toBe(false);
    expect(isSessionActive({ expiresAt: future, revokedAt: new Date().toISOString() })).toBe(false);
  });

  it("builds a host-only HttpOnly SameSite cookie and marks production Secure", () => {
    expect(sessionCookieOptions(false, 14_400)).toEqual({ httpOnly: true, secure: false, sameSite: "lax", path: "/", maxAge: 14_400 });
    expect(sessionCookieOptions(true, 14_400).secure).toBe(true);
  });

  it("restricts post-login redirects to private inquiry paths", () => {
    expect(safeInquiryRedirect("/inquiry/connection?tab=overview")).toBe("/inquiry/connection?tab=overview");
    expect(safeInquiryRedirect("https://outside.invalid/steal")).toBe("/inquiry");
    expect(safeInquiryRedirect("//outside.invalid/steal")).toBe("/inquiry");
    expect(safeInquiryRedirect("/inquiryx")).toBe("/inquiry");
    expect(safeInquiryRedirect("/inquiry/access")).toBe("/inquiry");
  });
});
