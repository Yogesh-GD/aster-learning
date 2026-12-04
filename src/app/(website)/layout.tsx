import type { ReactNode } from "react";
import { Navbar } from "@/components/website/navbar";
import { Footer } from "@/components/website/footer";

export default function WebsiteLayout({ children }: { children: ReactNode }) {
  return <><a className="skip-link" href="#main-content">Skip to content</a><Navbar />{children}<Footer /></>;
}
