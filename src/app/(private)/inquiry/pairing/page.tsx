import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PairingForm } from "@/components/private/pairing-form";
import { PrivateLoading } from "@/components/private/private-loading";
import { getCurrentSession } from "@/server/auth/session";

export default function PairingPage() {
  return <Suspense fallback={<PrivateLoading message="Checking device access…" />}><PairingContent /></Suspense>;
}

async function PairingContent() {
  await connection();
  const session = await getCurrentSession();
  if (session.state !== "authenticated") redirect("/inquiry/access");
  if (session.deviceId) redirect("/inquiry");
  return <main id="main-content" className="private-dashboard"><span className="private-form-icon" aria-hidden="true">2</span><h1>One private space.<br /><em>Two trusted devices.</em></h1><PairingForm /></main>;
}
