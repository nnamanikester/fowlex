import { type Built, first } from "./shared";

/** Confirming the email someone signed up with: the code to type, or the button. */
export function confirmEmail(p: { name: string; code: string; link: string; minutes: number }): Built {
  return {
    subject: `${p.code} is your Fowlex code`,
    preheader: `Enter it in Fowlex to confirm your email. It works for ${p.minutes} minutes.`,
    title: "Confirm your email",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Welcome to Fowlex. Enter this code where you're signing up to confirm this email is yours.",
      },
      { kind: "code", label: "Your code", value: p.code },
      { kind: "text", text: "Or confirm it with one tap:" },
      { kind: "button", label: "Confirm my email", href: p.link },
      {
        kind: "note",
        tone: "info",
        text: `The code and the button work once, for ${p.minutes} minutes. If you didn't sign up for Fowlex, ignore this email.`,
      },
    ],
    reason: "You get this because this email was used to sign up for Fowlex.",
  };
}
