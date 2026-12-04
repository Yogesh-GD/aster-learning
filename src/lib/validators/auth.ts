import { z } from "zod";

export const loginSchema = z.object({
  password: z.string().min(1, "Enter the shared access password.").max(1024, "The password is too long."),
});

export const loginResponseSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), authenticated: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }) }),
]);
