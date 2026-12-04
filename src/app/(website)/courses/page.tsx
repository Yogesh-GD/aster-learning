import type { Metadata } from "next";
import { CourseExplorer } from "@/components/website/course-explorer";

export const metadata: Metadata = {
  title: "Courses",
  description: "Explore thoughtful, practical courses in data, communication, and creative problem solving.",
  openGraph: { title: "Courses | Aster Learning", description: "Explore thoughtful, practical courses for curious people.", type: "website" },
};

export default function CoursesPage() {
  return <main id="main-content" className="inner-page">
    <section className="page-intro section-wrap"><p className="eyebrow">LEARN SOMETHING USEFUL</p><h1>Find your next<br /><em>starting point.</em></h1><p>Courses with room to explore, time to reflect, and ideas you can bring into the rest of your life.</p></section>
    <section className="courses-listing section-wrap" aria-label="Course catalog"><CourseExplorer /></section>
    <section className="catalog-note section-wrap"><p className="eyebrow">A NOTE ABOUT THIS CATALOG</p><p>Course descriptions and durations are sample content prepared for this website preview. Final course details will be added before enrollment is offered.</p></section>
  </main>;
}
