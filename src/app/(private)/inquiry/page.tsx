import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { LogoutButton } from "@/components/private/logout-button";
import { PrivateLoading } from "@/components/private/private-loading";
import { getCurrentSession } from "@/server/auth/session";
import { logAuthEvent } from "@/server/auth/logger";
import { PushNotifications } from "@/components/private/push-notifications";

export const metadata: Metadata = {
  title: "Private inquiry",
  description: "A private inquiry area for Aster Learning.",
  robots: { index: false, follow: false },
};

export default function InquiryPage() {
  return <Suspense fallback={<PrivateLoading />}><AuthenticatedInquiry /></Suspense>;
}

async function AuthenticatedInquiry() {
  await connection();
  const session = await getCurrentSession();
  if (session.state !== "authenticated") {
    if (session.state === "unauthenticated") logAuthEvent("AUTH_UNAUTHORIZED_ACCESS", "warn");
    redirect("/inquiry/access");
  }
  if (!session.deviceId || !session.participant) redirect("/inquiry/pairing");

  return <main id="main-content" className="private-dashboard">
    <span className="private-form-icon" aria-hidden="true"><ShieldCheck size={22} /></span>
    <p className="eyebrow">PRIVATE INQUIRY</p>
    <h1>You’re signed in,<br /><em>Participant {session.participant}.</em></h1>
    <p className="private-access-copy">This browser is associated with the paired Participant {session.participant} device identity.</p>
    <div className="private-dashboard-actions"><Link className="button button-dark" href="/inquiry/connection">Open connection area <ArrowRight size={15} aria-hidden="true" /></Link><Link className="button button-outline" href="/inquiry/devices">Manage devices</Link><Link className="button button-outline" href="/inquiry/diagnostics">Diagnostics</Link><LogoutButton /></div>
    <PushNotifications />
    <p className="private-dashboard-note">Your identity is derived from this browser’s server-validated device credential.</p>
  </main>;
}
