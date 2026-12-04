import { describe, expect, it } from "vitest";
import { loginSchema, loginResponseSchema } from "@/lib/validators/auth";

describe("authentication validation", () => {
  it("accepts a non-empty password without changing its value", () => {
    expect(loginSchema.parse({ password: "  correct horse  " }).password).toBe("  correct horse  ");
  });

  it("rejects missing, empty, and oversized password values", () => {
    expect(loginSchema.safeParse({}).success).toBe(false);
    expect(loginSchema.safeParse({ password: "" }).success).toBe(false);
    expect(loginSchema.safeParse({ password: "x".repeat(1025) }).success).toBe(false);
  });

  it("accepts only safe login response shapes", () => {
    expect(loginResponseSchema.safeParse({ ok: true, authenticated: true }).success).toBe(true);
    expect(loginResponseSchema.safeParse({ ok: false, error: { code: "AUTH_INVALID_CREDENTIALS", message: "Try again." } }).success).toBe(true);
    expect(loginResponseSchema.safeParse({ ok: true, passwordHash: "never" }).success).toBe(false);
  });
});
