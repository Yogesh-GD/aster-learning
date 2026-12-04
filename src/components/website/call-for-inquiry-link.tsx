import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export function CallForInquiryLink() {
  return <Link className="call-inquiry-link" href="/inquiry">Call for Inquiry <ArrowUpRight size={14} aria-hidden="true" /></Link>;
}
