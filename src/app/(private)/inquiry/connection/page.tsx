import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowLeft, Headphones } from "lucide-react";
import { LogoutButton } from "@/components/private/logout-button";
import { PrivateLoading } from "@/components/private/private-loading";
import { ConnectionPanel } from "@/components/private/connection-panel";
import { getCurrentSession } from "@/server/auth/session";
import { logAuthEvent } from "@/server/auth/logger";
import { getAuthStoreConfig } from "@/server/auth/config";
import { SupabaseAuthStore } from "@/server/auth/store";

export const metadata: Metadata = {
  title: "Connection area",
  description: "The Aster Learning private inquiry connection area is being prepared.",
  robots: { index: false, follow: false },
};

export default function InquiryConnectionPage() {
  return <Suspense fallback={<PrivateLoading />}><AuthenticatedConnection /></Suspense>;
}

async function AuthenticatedConnection() {
  await connection();
  const session = await getCurrentSession();
  if (session.state !== "authenticated") {
    if (session.state === "unauthenticated") logAuthEvent("AUTH_UNAUTHORIZED_ACCESS", "warn");
    redirect("/inquiry/access?next=%2Finquiry%2Fconnection");
  }
  if (!session.deviceId || !session.participant) redirect("/inquiry/pairing");

  let peerDeviceId: string | null = null;
  try {
    const devices = await new SupabaseAuthStore(getAuthStoreConfig()).listDevices();
    peerDeviceId = devices.find((device) => device.participant !== session.participant && !device.revoked_at)?.id ?? null;
  } catch {
    logAuthEvent("AUTH_STORAGE_ERROR", "error");
  }

  return <main id="main-content" className="private-dashboard connection-placeholder">
    <span className="private-form-icon" aria-hidden="true"><Headphones size={22} /></span>
    <p className="eyebrow">PRIVATE INQUIRY</p>
    <h1>Secure connection<br /><em>status.</em></h1>
    <ConnectionPanel participant={session.participant} peerDeviceId={peerDeviceId} />
    <div className="private-dashboard-actions"><Link className="back-link" href="/inquiry"><ArrowLeft size={15} aria-hidden="true" /> Back to private inquiry</Link><LogoutButton /></div>
  </main>;
}
