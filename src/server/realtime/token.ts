import "server-only";
import { createHmac } from "node:crypto";
import { getServerEnv } from "@/lib/env";
import { AuthConfigurationError } from "@/server/auth/errors";

function encode(value: string) { return Buffer.from(value).toString("base64url"); }

export function issueRealtimeJwt(input: { deviceId: string; sessionId: string }, now = new Date()) {
  const env = getServerEnv();
  const secret = env.SUPABASE_JWT_SECRET?.trim();
  if (!secret || secret.length < 32) throw new AuthConfigurationError();
  const issuedAt = Math.floor(now.getTime() / 1_000);
  const header = encode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims = encode(JSON.stringify({ aud: "authenticated", role: "authenticated", sub: input.deviceId, sid: input.sessionId, iat: issuedAt, exp: issuedAt + 60 }));
  const unsigned = `${header}.${claims}`;
  const signature = createHmac("sha256", secret).update(unsigned).digest("base64url");
  return { token: `${unsigned}.${signature}`, expiresIn: 60 };
}
