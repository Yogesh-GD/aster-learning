import Link from "next/link";
import { ArrowRight, BookmarkCheck, Compass, Sparkles } from "lucide-react";
import type { Course } from "@/data/website";

const categoryIcons = { "Data & technology": Compass, Communication: BookmarkCheck, "Creative thinking": Sparkles };

export function CourseCard({ course }: { course: Course }) {
  const Icon = categoryIcons[course.category];
  return <article className="course-card">
    <div className={`course-visual ${course.color}`} aria-hidden="true"><span className="course-number">{course.categoryLabel}</span><Icon className="course-icon" size={48} strokeWidth={1.1} /><span className="course-length">{course.duration}</span></div>
    <div className="course-info"><p className="course-type">{course.level}</p><h3>{course.title}</h3><p>{course.summary}</p><Link href={`/courses/${course.slug}`}>Course overview <ArrowRight size={15} aria-hidden="true" /></Link></div>
  </article>;
}
