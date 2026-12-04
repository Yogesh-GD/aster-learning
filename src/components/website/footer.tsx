import Link from "next/link";
import { BookOpen } from "lucide-react";
import { courses } from "@/data/website";

export function Footer() {
  return (
    <footer className="site-footer site-footer-full">
      <div className="footer-main">
        <div>
          <Link className="brand footer-brand" href="/">
            <span className="brand-mark"><BookOpen size={18} strokeWidth={1.8} /></span>
            <span>Aster<span className="brand-light">Learning</span></span>
          </Link>
          <p className="footer-description">Thoughtful learning for curious people. Find a course, build a skill, and take your next step with confidence.</p>
        </div>
        <div className="footer-column"><h2>Explore</h2><Link href="/">Home</Link><Link href="/courses">All courses</Link><Link href="/about">About Aster</Link><Link href="/contact">Contact</Link></div>
        <div className="footer-column"><h2>Courses</h2>{courses.map((course) => <Link key={course.slug} href={`/courses/${course.slug}`}>{course.title}</Link>)}</div>
        <div className="footer-column"><h2>Contact</h2><p>Public contact details will be added here before launch.</p><Link href="/contact">Visit contact page <span aria-hidden="true">↗</span></Link></div>
      </div>
      <div className="footer-bottom"><span>© Aster Learning</span><span>Content and contact details are being prepared for launch. Privacy and terms notices will be added before launch.</span></div>
    </footer>
  );
}
