import { z } from "zod";

export const signalEventSchema = z.enum(["offer", "answer", "ice"]);
const descriptionSchema = z.object({ type: z.enum(["offer", "answer"]), sdp: z.string().min(1).max(32_000) });
const iceSchema = z.object({ candidate: z.string().max(4_000), sdpMid: z.string().max(128).nullable().optional(), sdpMLineIndex: z.number().int().min(0).max(255).nullable().optional(), usernameFragment: z.string().max(256).optional() }).nullable();
export const callSignalPayloadSchema = z.union([descriptionSchema, iceSchema]);
export const signalTicketSchema = z.object({ callId: z.uuid(), event: signalEventSchema, payload: callSignalPayloadSchema });
export const verifySignalSchema = z.object({ ticket: z.string().min(20).max(2_000), callId: z.uuid(), event: signalEventSchema, payload: callSignalPayloadSchema });
