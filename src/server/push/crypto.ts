import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getServerEnv } from "@/lib/env";

function encryptionKey() {
  const value = getServerEnv().PUSH_ENCRYPTION_KEY;
  if (!value) throw new Error("PUSH_NOT_CONFIGURED");
  const key = Buffer.from(value, "base64url");
  if (key.length !== 32) throw new Error("PUSH_NOT_CONFIGURED");
  return key;
}
export function hashPushEndpoint(endpoint: string) { return createHash("sha256").update(endpoint).digest("hex"); }
export function encryptSubscription(value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64url"), iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url") };
}
export function decryptSubscription(ciphertext: string, iv: string, tag: string) {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8")) as { endpoint: string; keys: { p256dh: string; auth: string } };
}
