import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getServerEnv } from "@/lib/env";
import { AuthConfigurationError } from "@/server/auth/errors";

export type SignalEvent = "offer" | "answer" | "ice";
type Claims = { callId: string; participant: "A" | "B"; deviceId: string; sessionId: string; event: SignalEvent; payloadHash: string; exp: number };

function key() {
  const secret = getServerEnv().SUPABASE_JWT_SECRET?.trim();
  if (!secret || secret.length < 32) throw new AuthConfigurationError();
  return secret;
}

function b64(value: string) { return Buffer.from(value).toString("base64url"); }
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
export function signalPayloadHash(value: unknown) { return createHash("sha256").update(canonical(value)).digest("hex"); }

export function issueSignalTicket(claims: Omit<Claims, "exp">, now = Date.now()) {
  const content = b64(JSON.stringify({ ...claims, exp: Math.floor(now / 1_000) + 90 } satisfies Claims));
  const signature = createHmac("sha256", key()).update(content).digest("base64url");
  return `${content}.${signature}`;
}

export function readSignalTicket(ticket: string, now = Date.now()): Claims | null {
  const [content, signature, extra] = ticket.split(".");
  if (!content || !signature || extra) return null;
  const expected = createHmac("sha256", key()).update(content).digest();
  let received: Buffer;
  try { received = Buffer.from(signature, "base64url"); } catch { return null; }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(content, "base64url").toString("utf8")) as Claims;
  if (!claims.callId || !claims.deviceId || !claims.sessionId || !["A", "B"].includes(claims.participant) || !["offer", "answer", "ice"].includes(claims.event) || !/^[0-9a-f]{64}$/.test(claims.payloadHash) || claims.exp <= Math.floor(now / 1_000)) return null;
    return claims;
  } catch { return null; }
}
