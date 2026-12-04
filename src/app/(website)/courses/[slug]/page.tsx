import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { notFound } from "next/navigation";
import { courses } from "@/data/website";

type CoursePageProps = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return courses.map((course) => ({ slug: course.slug }));
}

export async function generateMetadata({ params }: CoursePageProps): Promise<Metadata> {
  const { slug } = await params;
  const course = courses.find((item) => item.slug === slug);
  if (!course) return { title: "Course not found" };
  return { title: course.title, description: course.summary, openGraph: { title: `${course.title} | Aster Learning`, description: course.summary, type: "article" } };
}

export default async function CourseDetailPage({ params }: CoursePageProps) {
  const { slug } = await params;
  const course = courses.find((item) => item.slug === slug);
  if (!course) notFound();
  return <main id="main-content" className="inner-page course-detail-page">
    <div className="section-wrap"><Link className="back-link" href="/courses"><ArrowLeft size={15} aria-hidden="true" /> All courses</Link></div>
    <section className="course-detail section-wrap">
      <div className={`course-detail-art ${course.color}`} aria-hidden="true"><span>{course.categoryLabel}</span><span className="detail-art-mark">✳</span><span>{course.duration} · {course.level}</span></div>
      <div className="course-detail-copy"><p className="eyebrow">{course.categoryLabel} / COURSE OVERVIEW</p><h1>{course.title}</h1><p className="course-detail-lead">{course.description}</p><p className="catalog-caveat">This is sample course information. Final content and availability will be confirmed before enrollment opens.</p><h2>What you’ll explore</h2><ul className="outcome-list">{course.outcomes.map((outcome) => <li key={outcome}><Check size={16} aria-hidden="true" />{outcome}</li>)}</ul><Link className="button button-dark" href={`/contact?subject=${encodeURIComponent(`Question about ${course.title}`)}`}>Ask about this course <ArrowRight size={15} aria-hidden="true" /></Link></div>
    </section>
  </main>;
}
