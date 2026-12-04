import type { ReactNode } from "react";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { ServiceWorkerRegistration } from "@/components/private/push-notifications";

export default function PrivateInquiryLayout({ children }: { children: ReactNode }) {
  return <div className="private-shell">
    <ServiceWorkerRegistration />
    <header className="private-header"><Link className="brand" href="/" aria-label="Aster Learning home"><span className="brand-mark"><BookOpen size={18} aria-hidden="true" /></span><span>Aster<span className="brand-light">Learning</span></span></Link><span className="private-header-label">PRIVATE INQUIRY</span></header>
    {children}
    <footer className="private-footer"><span>© Aster Learning</span><Link href="/about">About Aster</Link></footer>
  </div>;
}
