import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";

const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function proxy(request: NextRequest) {
  const supplied = request.headers.get("x-correlation-id");
  const id = supplied && validId.test(supplied) ? supplied : randomUUID();
  const headers = new Headers(request.headers);
  headers.set("x-correlation-id", id);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("x-correlation-id", id);
  return response;
}
export const config = { matcher: "/api/:path*" };
