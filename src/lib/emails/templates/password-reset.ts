import { type Built, first } from "./shared";

export function passwordReset(p: { name: string; link: string; minutes: number }): Built {
  return {
    subject: "Reset your Fowlex password",
    preheader: `Choose a new password. The link works for ${p.minutes} minutes.`,
    title: "Reset your password",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      { kind: "text", text: "Someone (hopefully you) asked to reset the password for your Fowlex account." },
      { kind: "button", label: "Choose a new password", href: p.link },
      {
        kind: "note",
        tone: "info",
        text: `The link works once and expires in ${p.minutes} minutes. If you didn't ask, ignore this email: your password stays as it is.`,
      },
    ],
    reason: "You get this because a password reset was asked for on your account.",
  };
}
