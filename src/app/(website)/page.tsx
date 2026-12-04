import type { Metadata } from "next";
import { HomeContent } from "@/components/home-content";

export const metadata: Metadata = {
  title: "Make space for what’s next",
  description: "Thoughtful, practical courses for curious people. Find a course, build a skill, and take your next step with confidence.",
  openGraph: { title: "Make space for what’s next | Aster Learning", description: "Thoughtful, practical learning for curious people.", type: "website" },
};

export default function HomePage() {
  return <main id="main-content"><HomeContent /></main>;
}
