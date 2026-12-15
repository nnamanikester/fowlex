/**
 * The ways to reach Fowlex from the app's Help menu, as links. Pure and client-safe: the menu, the
 * contact page and the tests read them the same way.
 */

/** Fowlex's support contacts, as the console set them; empty hides that way. */
export type SupportContacts = { whatsapp: string; email: string };

/** "Chat on WhatsApp": wa.me with a first message naming the business, so Fowlex knows who it is. */
export function whatsappHref(number: string, business: string) {
  const digits = number.replace(/\D/g, "");
  const text = `Hello Fowlex, I'm writing from ${business || "my business"} about the app.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** "Email us": the email app, with a subject naming the business. */
export function mailtoHref(email: string, business: string) {
  return `mailto:${email}?subject=${encodeURIComponent(`Help with Fowlex (${business || "my business"})`)}`;
}

/** The contact form, remembering the page someone was on. */
export const contactHref = (from?: string | null) =>
  from && from.startsWith("/") && !from.startsWith("/help/contact")
    ? `/help/contact?from=${encodeURIComponent(from)}`
    : "/help/contact";
