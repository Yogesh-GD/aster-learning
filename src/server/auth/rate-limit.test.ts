import { describe, expect, it } from "vitest";
import { hashRateLimitKey } from "@/server/auth/rate-limit";

describe("login rate limit key", () => {
  it("stores only a keyed digest of the client address", () => {
    const request = new Request("https://aster.invalid/api/auth/login", { headers: { "x-real-ip": "203.0.113.24" } });
    const key = hashRateLimitKey(request, "test-only-service-key");
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(key).not.toContain("203.0.113.24");
    expect(key).not.toBe(hashRateLimitKey(request, "different-test-key"));
  });
});
