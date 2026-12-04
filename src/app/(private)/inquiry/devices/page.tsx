import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { DeviceManager } from "@/components/private/device-manager";
import { PrivateLoading } from "@/components/private/private-loading";
import { getCurrentSession } from "@/server/auth/session";

export default function DevicesPage() {
  return <Suspense fallback={<PrivateLoading message="Loading paired devices…" />}><DevicesContent /></Suspense>;
}

async function DevicesContent() {
  await connection();
  const session = await getCurrentSession();
  if (session.state !== "authenticated") redirect("/inquiry/access");
  if (!session.deviceId || !session.participant) redirect("/inquiry/pairing");
  return <main id="main-content" className="private-dashboard device-dashboard">
    <p className="eyebrow">DEVICE MANAGEMENT</p><h1>Two trusted<br /><em>devices.</em></h1>
    <p className="private-access-copy">Signed in as Participant {session.participant}. Device credentials are never displayed.</p>
    <DeviceManager participant={session.participant} currentDeviceId={session.deviceId} />
    <Link className="back-link" href="/inquiry">Back to private inquiry</Link>
  </main>;
}
