import { faqs } from "@/data/website";
import { SectionHeading } from "@/components/website/section-heading";

export function FAQSection() {
  return <section className="faq-section section-wrap" aria-labelledby="faq-heading">
    <SectionHeading eyebrow="GOOD TO KNOW" title={<span id="faq-heading">A few helpful<br /><em>answers.</em></span>} description="A little more about how learning at Aster works." />
    <div className="faq-list">{faqs.map((faq) => <details key={faq.question}><summary>{faq.question}<span aria-hidden="true">+</span></summary><p>{faq.answer}</p></details>)}</div>
  </section>;
}
