import type { Metadata } from "next";
import { Mail, MessageCircle } from "lucide-react";
import { ContactForm } from "@/components/website/contact-form";

export const metadata: Metadata = {
  title: "Contact",
  description: "Get in touch with Aster Learning or share a question about courses.",
  openGraph: { title: "Contact | Aster Learning", description: "Questions about learning at Aster? Find contact information here.", type: "website" },
};

export default function ContactPage() {
  return <main id="main-content" className="inner-page">
    <section className="page-intro section-wrap"><p className="eyebrow">LET’S START A CONVERSATION</p><h1>Questions are<br /><em>a good beginning.</em></h1><p>Curious about a course or want to learn more? This page is being prepared for inquiries.</p></section>
    <section className="contact-layout section-wrap">
      <div className="contact-aside"><p className="eyebrow">CONTACT ASTER</p><h2>We’re getting<br />the details ready.</h2><p>Public contact information will be added here when it is confirmed.</p><div className="contact-placeholder"><Mail size={18} aria-hidden="true" /><div><strong>Email</strong><span>Address to be published before launch</span></div></div><div className="contact-placeholder"><MessageCircle size={18} aria-hidden="true" /><div><strong>Course questions</strong><span>Use the preview form to review its fields. Messages are not delivered.</span></div></div></div>
      <div className="contact-form-panel"><h2>Send a question</h2><p>Form preview — messages are not sent or stored.</p><ContactForm /></div>
    </section>
  </main>;
}
