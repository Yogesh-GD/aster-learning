export type Course = {
  slug: string;
  title: string;
  category: "Data & technology" | "Communication" | "Creative thinking";
  categoryLabel: string;
  duration: string;
  level: string;
  summary: string;
  description: string;
  outcomes: string[];
  featured: boolean;
  color: "sage" | "peach" | "blue";
};

export const courses: Course[] = [
  {
    slug: "foundations-of-data",
    title: "Foundations of Data",
    category: "Data & technology",
    categoryLabel: "DATA & TECHNOLOGY",
    duration: "6 weeks",
    level: "Starting out",
    summary: "Build confidence with data, from asking better questions to making clear, evidence-led decisions.",
    description: "A practical introduction to reading, questioning, and communicating with data. Work through approachable examples and build a repeatable way to make sense of information.",
    outcomes: ["Read common data visualizations with confidence", "Ask useful questions about a dataset", "Present a clear, evidence-led conclusion"],
    featured: true,
    color: "sage",
  },
  {
    slug: "writing-with-clarity",
    title: "Writing with Clarity",
    category: "Communication",
    categoryLabel: "COMMUNICATION",
    duration: "4 weeks",
    level: "All experience levels",
    summary: "Turn complex ideas into thoughtful writing that people can understand, remember, and use.",
    description: "Practice shaping a message for its reader, organizing your ideas, and editing with purpose. Short exercises help you apply each lesson to writing you already do.",
    outcomes: ["Shape a message around its reader and purpose", "Organize ideas into a clear structure", "Edit a draft for clarity and tone"],
    featured: true,
    color: "peach",
  },
  {
    slug: "creative-problem-solving",
    title: "Creative Problem Solving",
    category: "Creative thinking",
    categoryLabel: "CREATIVE THINKING",
    duration: "5 weeks",
    level: "Starting out",
    summary: "Explore possibilities and move meaningful ideas into action with a flexible toolkit for solving problems.",
    description: "Learn a simple process for understanding a challenge, generating options, and testing a small next step. The course makes room for reflection as well as action.",
    outcomes: ["Frame a challenge before jumping to solutions", "Generate and compare possible approaches", "Plan a small, useful experiment"],
    featured: true,
    color: "blue",
  },
];

export type Testimonial = {
  quote: string;
  attribution: string;
  label: string;
};

// Replace this sample with learner feedback that has been approved for publication.
export const testimonials: Testimonial[] = [
  {
    quote: "I didn’t need another thing to keep up with. I needed a place that helped me see what I could do next.",
    attribution: "Approved learner name",
    label: "Testimonial placeholder — replace before launch",
  },
];

export type FAQ = { question: string; answer: string };

export const faqs: FAQ[] = [
  { question: "How do the courses fit around a busy week?", answer: "Course material is designed to be worked through at a flexible pace. Check each course page for its suggested duration and plan the time that works for you." },
  { question: "Do I need experience before I start?", answer: "Each course page describes its starting level. The introductory courses are designed to welcome learners who are new to the topic." },
  { question: "Can I ask someone which course is right for me?", answer: "Yes. Use the contact page to see the available inquiry options. The contact form is currently a preview and does not send messages." },
];

export const learningHighlights = [
  { title: "Clear by design", body: "Focused lessons make it easier to find the idea that matters and put it into practice." },
  { title: "Room to explore", body: "Flexible pacing gives you space to learn alongside the rest of your life." },
  { title: "Made for real work", body: "Exercises connect new ideas to everyday questions and practical next steps." },
];

export const learningBenefits = [
  { title: "Focused lessons", body: "Spend your attention on one useful idea at a time, with explanations that keep the next step clear." },
  { title: "Practice as you go", body: "Try a concept in a small exercise and connect it to the kinds of questions you already encounter." },
  { title: "Progress at your pace", body: "Return to the material, reflect on what changed, and decide where you would like to go next." },
];
