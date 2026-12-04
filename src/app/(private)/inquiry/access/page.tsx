import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { AccessForm } from "@/components/private/access-form";
import { PrivateLoading } from "@/components/private/private-loading";
import { safeInquiryRedirect } from "@/server/auth/crypto";
import { getCurrentSession } from "@/server/auth/session";

export const metadata: Metadata = {
  title: "Private access",
  description: "Sign in to the Aster Learning private inquiry area.",
  robots: { index: false, follow: false },
};

type AccessPageProps = { searchParams: Promise<{ next?: string | string[] }> };

export default function InquiryAccessPage({ searchParams }: AccessPageProps) {
  return <Suspense fallback={<PrivateLoading message="Preparing private access…" />}><InquiryAccess searchParams={searchParams} /></Suspense>;
}

async function InquiryAccess({ searchParams }: AccessPageProps) {
  await connection();
  const params = await searchParams;
  const next = Array.isArray(params.next) ? params.next[0] : params.next;
  const redirectTo = safeInquiryRedirect(next);
  const session = await getCurrentSession();
  if (session.state === "authenticated") redirect(redirectTo);
  return <main id="main-content" className="private-access-page"><AccessForm redirectTo={redirectTo} unauthorizedDevice={session.state === "device-unauthorized"} /></main>;
}
