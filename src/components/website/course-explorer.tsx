"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { courses } from "@/data/website";
import { CourseCard } from "@/components/website/course-card";

const filters = ["All courses", "Data & technology", "Communication", "Creative thinking"] as const;
type Filter = typeof filters[number];

export function CourseExplorer() {
  const [filter, setFilter] = useState<Filter>("All courses");
  const reducedMotion = useReducedMotion();
  const visibleCourses = filter === "All courses" ? courses : courses.filter((course) => course.category === filter);
  return <>
    <div className="course-filters" role="group" aria-label="Filter courses by category">
      {filters.map((item) => <button key={item} type="button" aria-pressed={filter === item} className={filter === item ? "filter-chip active" : "filter-chip"} onClick={() => setFilter(item)}>{item}</button>)}
    </div>
    <p className="filter-result-count" aria-live="polite">Showing {visibleCourses.length} {visibleCourses.length === 1 ? "course" : "courses"}</p>
    <div className="course-grid course-grid-explorer">
      <AnimatePresence mode="popLayout">
        {visibleCourses.map((course) => <motion.div key={course.slug} layout={!reducedMotion} initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: reducedMotion ? 0 : .18 }}><CourseCard course={course} /></motion.div>)}
      </AnimatePresence>
    </div>
  </>;
}
