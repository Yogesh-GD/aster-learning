import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "sonner";

export const metadata: Metadata = {
  title: { default: "Aster Learning | Make space for what’s next", template: "%s | Aster Learning" },
  description: "Thoughtful, practical learning for curious people. Find a course, build a skill, and take your next step with confidence.",
  manifest: "/manifest.webmanifest",
  icons: { apple: "/apple-touch-icon.png" },
  openGraph: {
    type: "website",
    siteName: "Aster Learning",
    title: "Aster Learning | Make space for what’s next",
    description: "Thoughtful, practical learning for curious people.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>{children}<Toaster position="top-center" richColors /></body>
    </html>
  );
}
