import { type Built, first } from "./shared";

/** A password changed (from the account page, or a reset link): so a change they didn't make is seen. */
export function passwordChanged(p: { name: string; link: string }): Built {
  return {
    subject: "Your Fowlex password was changed",
    preheader: "If that was you, there's nothing to do.",
    title: "Your password was changed",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "The password for your Fowlex account was just changed, and every other device was signed out.",
      },
      {
        kind: "note",
        tone: "warning",
        text: "If you didn't change it, reset your password now and write to support@fowlex.com: someone may know your old one.",
      },
      { kind: "button", label: "Reset my password", href: p.link },
    ],
    reason: "You get this because your Fowlex password was changed.",
  };
}
