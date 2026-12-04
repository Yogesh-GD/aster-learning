import type { Testimonial } from "@/data/website";

export function TestimonialCard({ testimonial }: { testimonial: Testimonial }) {
  return <figure className="testimonial-card"><figcaption className="eyebrow">{testimonial.label}</figcaption><blockquote>“{testimonial.quote}”</blockquote><p className="testimonial-attribution">{testimonial.attribution}</p></figure>;
}
