import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, BookOpenCheck, Compass, Sparkles } from "lucide-react";
import { courses, learningBenefits, learningHighlights, testimonials } from "@/data/website";
import { CourseCard } from "@/components/website/course-card";
import { FAQSection } from "@/components/website/faq-section";
import { MotionReveal } from "@/components/website/motion-reveal";
import { SectionHeading } from "@/components/website/section-heading";
import { TestimonialCard } from "@/components/website/testimonial-card";

const highlightIcons = [Compass, BookOpenCheck, Sparkles];

export function HomeContent() {
  return <>
    <section className="hero section-wrap">
      <MotionReveal className="hero-copy">
        <p className="eyebrow"><span className="eyebrow-dot" /> LEARNING, WITH ROOM TO GROW</p>
        <h1>Make space<br />for <em>what’s next.</em></h1>
        <p className="hero-intro">Good learning opens doors you didn’t know were there. Find a course, build a skill, and take your next step with confidence.</p>
        <div className="hero-actions"><Link className="button button-dark" href="/courses">Explore courses <ArrowRight size={16} aria-hidden="true" /></Link><Link className="text-link" href="#approach">How we teach <ArrowDown size={15} aria-hidden="true" /></Link></div>
        <div className="hero-proof"><div className="avatar-stack" aria-hidden="true"><span>A</span><span>+</span></div><p><strong>Made for curious people.</strong><br />Learn at your pace, your way.</p></div>
      </MotionReveal>
      <MotionReveal className="hero-art" delay={.08}>
        <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><div className="art-sun" />
        <div className="art-leaf leaf-one" aria-hidden="true">✳</div><div className="art-leaf leaf-two" aria-hidden="true">✳</div>
        <div className="book-illustration" aria-hidden="true"><div className="book-page page-left"><span /><span /><span /><i /></div><div className="book-page page-right"><span /><span /><span /><i /></div><div className="book-spine" /></div>
        <div className="art-caption"><span>LEARN AT YOUR PACE</span><span>Every next step starts somewhere</span></div>
      </MotionReveal>
    </section>

    <section className="trust-strip" aria-label="Learning principles"><p>LEARNING THAT FITS REAL LIFE</p><span>Flexible by design</span><span>Made for doing</span><span>Guided by people</span><span>Built for what’s next</span></section>

    <section className="courses-section section-wrap" aria-labelledby="featured-courses-heading">
      <SectionHeading eyebrow="A GOOD PLACE TO BEGIN" title={<span id="featured-courses-heading">Small steps.<br /><em>New possibilities.</em></span>} description="Practical courses designed to help you move forward, whether you’re starting fresh or sharpening what you know." />
      <MotionReveal><div className="course-grid">{courses.filter((course) => course.featured).map((course) => <CourseCard key={course.slug} course={course} />)}</div></MotionReveal>
      <div className="center-action"><Link className="button button-outline" href="/courses">Browse all courses <ArrowRight size={16} aria-hidden="true" /></Link></div>
    </section>

    <section className="approach-section" id="approach"><div className="approach-inner section-wrap">
      <MotionReveal className="approach-art"><div className="approach-circle"><span>curiosity</span><span>practice</span><span>progress</span><div aria-hidden="true">✳</div></div><p className="note-card">A little progress<br />is still progress. <span aria-hidden="true">↗</span></p></MotionReveal>
      <div className="approach-copy"><p className="eyebrow">A MORE HUMAN WAY TO LEARN</p><h2>Learning should<br />feel like <em>possibility.</em></h2><p>Life is busy, goals change, and no two learning journeys look the same. We make useful ideas clear, welcoming, and easier to put into practice.</p><ul>{learningHighlights.map((item, index) => <li key={item.title}><span>0{index + 1}</span><span><strong>{item.title}</strong> — {item.body}</span></li>)}</ul><Link className="text-link" href="/about">Get to know Aster <ArrowRight size={15} aria-hidden="true" /></Link></div>
    </div></section>

    <section className="benefits-section section-wrap" aria-labelledby="benefits-heading">
      <SectionHeading eyebrow="A THOUGHTFUL WAY FORWARD" title={<span id="benefits-heading">Learning that meets<br /><em>you where you are.</em></span>} description="A few principles guide the way every course is planned and taught." />
      <div className="benefit-grid">{learningBenefits.map((benefit, index) => { const Icon = highlightIcons[index]; return <MotionReveal key={benefit.title} delay={index * .04}><article className="benefit-card"><span className="benefit-icon"><Icon size={22} strokeWidth={1.5} aria-hidden="true" /></span><p className="eyebrow">0{index + 1} / HOW WE TEACH</p><h3>{benefit.title}</h3><p>{benefit.body}</p></article></MotionReveal>; })}</div>
    </section>

    <section className="quote-section section-wrap" aria-label="Learner reflection placeholder"><p className="eyebrow">A NOTE FROM A LEARNER</p>{testimonials.map((testimonial) => <TestimonialCard key={testimonial.label} testimonial={testimonial} />)}</section>
    <FAQSection />

    <section className="closing-cta section-wrap"><div><p className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</p><h2>Curiosity looks<br />good on you.</h2></div><div><p>Start with one idea. We’ll help you figure out the rest.</p><Link className="button button-light" href="/courses">Explore the courses <ArrowUpRight size={16} aria-hidden="true" /></Link></div><span className="cta-spark" aria-hidden="true">✳</span></section>
  </>;
}
