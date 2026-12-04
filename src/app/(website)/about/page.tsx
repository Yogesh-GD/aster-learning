import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Compass, HeartHandshake, Lightbulb } from "lucide-react";
import { CallForInquiryLink } from "@/components/website/call-for-inquiry-link";
import { MotionReveal } from "@/components/website/motion-reveal";

export const metadata: Metadata = {
  title: "About",
  description: "Learn about Aster Learning’s thoughtful, practical approach to education.",
  openGraph: { title: "About Aster Learning", description: "A thoughtful, practical approach to learning.", type: "website" },
};

const principles = [
  { title: "Start with curiosity", text: "Good questions make a generous starting point. We invite learners to explore before expecting them to have every answer.", icon: Compass },
  { title: "Make ideas useful", text: "Clear explanations and relevant practice help connect a new idea to the decisions and work around us.", icon: Lightbulb },
  { title: "Leave room for people", text: "Learning takes different shapes. Our approach makes space for reflection, different paces, and asking for guidance.", icon: HeartHandshake },
];

export default function AboutPage() {
  return <main id="main-content" className="inner-page">
    <section className="page-intro section-wrap about-intro"><p className="eyebrow">A LITTLE ABOUT ASTER</p><h1>Education for the<br /><em>next possibility.</em></h1><p>Aster Learning is being shaped around one simple idea: learning should help people see what they can do next.</p></section>
    <section className="about-story section-wrap"><MotionReveal className="about-story-art"><div className="approach-circle"><span>curiosity</span><span>practice</span><span>progress</span><div aria-hidden="true">✳</div></div></MotionReveal><div className="about-story-copy"><p className="eyebrow">OUR PURPOSE</p><h2>Make learning feel<br /><em>possible.</em></h2><p>We are building a welcoming place for practical education: focused courses, clear guidance, and space to learn at a pace that works for you.</p><p>This website is an early preview. Program details and organizational information will be updated as they are confirmed.</p></div></section>
    <section className="mission-band"><div className="section-wrap mission-grid"><article><p className="eyebrow">OUR MISSION</p><h2>Help people take<br />a meaningful next step.</h2><p>We aim to make useful knowledge easier to explore, understand, and apply.</p></article><article><p className="eyebrow">OUR VISION</p><h2>A lifelong practice<br />of staying curious.</h2><p>We hope to build a learning community where growth can feel open, personal, and grounded in everyday life.</p></article></div></section>
    <section className="philosophy-section section-wrap"><div className="philosophy-heading"><p className="eyebrow">HOW WE THINK ABOUT LEARNING</p><h2>Clear, human,<br /><em>and useful.</em></h2></div><div className="principle-grid">{principles.map(({ title, text, icon: Icon }, index) => <article className="principle-card" key={title}><span className="principle-icon"><Icon size={22} strokeWidth={1.5} aria-hidden="true" /></span><p className="eyebrow">0{index + 1}</p><h3>{title}</h3><p>{text}</p></article>)}</div></section>
    <section className="about-highlights section-wrap"><p className="eyebrow">WHAT WE’RE BUILDING</p><h2>A considered place<br /><em>to keep learning.</em></h2><ul><li>Course pathways with clear starting points</li><li>Practical examples and thoughtful exercises</li><li>Guidance that leaves room for individual pace</li></ul><p className="catalog-caveat">These are design principles for the site preview, not claims about a launched program or measured outcomes.</p></section>
    <section className="about-cta section-wrap"><div><p className="eyebrow">WANT TO LEARN MORE?</p><h2>We’d be glad to<br /><em>hear from you.</em></h2></div><div className="about-cta-links"><Link className="button button-dark" href="/contact">Visit contact page <ArrowRight size={15} aria-hidden="true" /></Link><p>For a private inquiry, use the <CallForInquiryLink /> entry. That channel is being prepared.</p></div></section>
  </main>;
}
