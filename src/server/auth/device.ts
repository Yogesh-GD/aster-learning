import "server-only";
import { cookies } from "next/headers";
import { DEVICE_COOKIE_NAME, hashDeviceCredential, SESSION_COOKIE_NAME } from "@/server/auth/crypto";
import { validateSessionToken } from "@/server/auth/session";

export async function getDeviceRequestContext() {
  const jar = await cookies();
  const status = await validateSessionToken(jar.get(SESSION_COOKIE_NAME)?.value, jar.get(DEVICE_COOKIE_NAME)?.value);
  return { jar, status };
}

export function deviceCredentialHash(value: string) { return hashDeviceCredential(value); }
