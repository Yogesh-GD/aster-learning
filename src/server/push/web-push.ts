import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { getServerEnv } from "@/lib/env";

let configured = false;
export function pushConfigured() {
  const env = getServerEnv();
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT && env.PUSH_ENCRYPTION_KEY);
}
export function vapidPublicKey() {
  const env = getServerEnv();
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) throw new Error("PUSH_NOT_CONFIGURED");
  if (!configured) { setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY); configured = true; }
  return env.VAPID_PUBLIC_KEY;
}
export async function sendIncomingCall(subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, callId: string) {
  vapidPublicKey();
  await sendNotification(subscription, JSON.stringify({ type: "incoming-call", callId }), { TTL: 45, urgency: "high" });
}
