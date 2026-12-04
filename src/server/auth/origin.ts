import "server-only";
import { getServerEnv } from "@/lib/env";

export function isSameOriginRequest(request: Request) {
  const requestOrigin = request.headers.get("origin");
  if (!requestOrigin) return false;
  try {
    const expectedOrigin = getServerEnv().NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin;
    if (new URL(requestOrigin).origin !== new URL(expectedOrigin).origin) return false;
    const fetchSite = request.headers.get("sec-fetch-site");
    return fetchSite !== "cross-site";
  } catch {
    return false;
  }
}

export function authErrorResponse(code: string, message: string, status: number, extraHeaders?: HeadersInit) {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store, max-age=0");
  headers.set("X-Content-Type-Options", "nosniff");
  return Response.json({ ok: false, error: { code, message } }, { status, headers });
}

export function authSuccessResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
}
