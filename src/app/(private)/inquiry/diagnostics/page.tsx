import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { DiagnosticsClient } from "@/components/private/diagnostics-client";
import { getCurrentSession } from "@/server/auth/session";
import { getAuthStoreConfig } from "@/server/auth/config";
import { SupabaseAuthStore } from "@/server/auth/store";
import { getServerEnv } from "@/lib/env";

export const metadata = { title: "Private diagnostics", robots: { index: false, follow: false } };
export default function DiagnosticsPage() { return <Suspense fallback={<main className="private-dashboard"><p>Loading secure diagnostics…</p></main>}><ProtectedDiagnostics /></Suspense>; }
async function ProtectedDiagnostics() {
  await connection();
  const session = await getCurrentSession();
  if (session.state !== "authenticated") redirect("/inquiry/access");
  if (!session.deviceId || !session.participant) redirect("/inquiry/pairing");
  const env = getServerEnv();
  const signaling = env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_JWT_SECRET ? "Configured (live status in connection area)" : "Not configured";
  let database = "Unavailable"; let presence = "Unknown"; let push = "Unknown"; let call = "No successful call recorded";
  try {
    const store = new SupabaseAuthStore(getAuthStoreConfig());
    const [rows, lastSuccess, hasPush] = await Promise.all([store.listPresence(), store.lastSuccessfulCall(), store.hasPushSubscription(session.deviceId, new Date())]);
    database = "Healthy";
    const ownPresence = rows.find((row) => row.device_id === session.deviceId);
    presence = ownPresence ? `${ownPresence.state} (last reported ${new Date(ownPresence.updated_at).toLocaleTimeString()})` : "Offline or stale";
    push = hasPush ? "Registered" : "Not registered";
    if (lastSuccess) call = new Date(lastSuccess.connected_at).toLocaleString();
  } catch { database = "Unavailable"; }
  return <main className="private-dashboard"><p className="eyebrow">PRIVATE DIAGNOSTICS</p><h1>System <em>status.</em></h1><p className="private-access-copy">Diagnostics show session-safe device and browser state. They do not expose credentials, private keys, or database details.</p>
    <dl className="diagnostics-list"><div><dt>Application</dt><dd>Healthy</dd></div><div><dt>Database</dt><dd>{database}</dd></div><div><dt>Authentication</dt><dd>Authenticated</dd></div><div><dt>Participant slot</dt><dd>{session.participant}</dd></div><div><dt>Device status</dt><dd>Paired and active</dd></div><div><dt>Presence</dt><dd>{presence}</dd></div><div><dt>Signaling</dt><dd>{signaling}</dd></div><div><dt>Push</dt><dd>{push}</dd></div><div><dt>Last successful call</dt><dd>{call}</dd></div></dl>
    <DiagnosticsClient /><p className="private-dashboard-actions"><Link className="button button-outline" href="/inquiry">Back to private area</Link></p>
  </main>;
}
