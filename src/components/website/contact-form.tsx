"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

const contactSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(100, "Please keep your name under 100 characters."),
  email: z.email("Enter a valid email address.").max(254, "Please use a shorter email address."),
  subject: z.string().trim().min(3, "Please add a short subject.").max(120, "Please keep the subject under 120 characters."),
  message: z.string().trim().min(10, "Please share a little more detail (at least 10 characters).").max(3000, "Please keep your message under 3000 characters."),
});

type ContactValues = z.infer<typeof contactSchema>;

export function ContactForm() {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<ContactValues>({
    resolver: zodResolver(contactSchema),
    defaultValues: { name: "", email: "", subject: "", message: "" },
  });

  function onSubmit() {
    // Deliberately do not send or retain anything until a contact service is configured.
    toast.success("Form preview complete. Your message was not sent because delivery is not configured yet.");
  }

  function onInvalid() {
    toast.error("Please correct the highlighted fields before reviewing the form.");
  }

  return <form className="contact-form" noValidate onSubmit={handleSubmit(onSubmit, onInvalid)}>
    <p className="form-notice" role="status">Preview only: submitting this form will not send or store your message.</p>
    <div className="form-field"><label htmlFor="contact-name">Name</label><input id="contact-name" autoComplete="name" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "contact-name-error" : undefined} {...register("name")} />{errors.name && <p className="field-error" id="contact-name-error" role="alert">{errors.name.message}</p>}</div>
    <div className="form-field"><label htmlFor="contact-email">Email</label><input id="contact-email" type="email" autoComplete="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "contact-email-error" : undefined} {...register("email")} />{errors.email && <p className="field-error" id="contact-email-error" role="alert">{errors.email.message}</p>}</div>
    <div className="form-field"><label htmlFor="contact-subject">Subject</label><input id="contact-subject" aria-invalid={Boolean(errors.subject)} aria-describedby={errors.subject ? "contact-subject-error" : undefined} {...register("subject")} />{errors.subject && <p className="field-error" id="contact-subject-error" role="alert">{errors.subject.message}</p>}</div>
    <div className="form-field"><label htmlFor="contact-message">Message</label><textarea id="contact-message" rows={5} aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? "contact-message-error" : undefined} {...register("message")} />{errors.message && <p className="field-error" id="contact-message-error" role="alert">{errors.message.message}</p>}</div>
    <button className="button button-dark submit-button" type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>{isSubmitting ? "Checking…" : "Review message"}{isSubmitting && <span className="loading-dot" aria-hidden="true" />}</button>
  </form>;
}
