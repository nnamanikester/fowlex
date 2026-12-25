import { type Built, first } from "./shared";

/** The receipt for a message sent to Fowlex from the app's Help: we have it, and how it's answered. */
export function supportReceived(p: {
  name: string;
  number: string;
  topic: string;
  message: string;
  link: string;
}): Built {
  return {
    subject: `We got your message (${p.number})`,
    preheader: "Someone at Fowlex will answer you by email, usually within a working day.",
    title: "We got your message",
    greeting: `Hello ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Thanks for writing. Someone at Fowlex will read it and answer you by email, usually within a working day.",
      },
      {
        kind: "summary",
        rows: [
          { label: "Reference", value: p.number },
          { label: "About", value: p.topic },
        ],
      },
      { kind: "note", tone: "info", title: "You wrote", text: p.message },
      { kind: "button", label: "See your messages", href: p.link },
    ],
    reason: "You get this because you sent Fowlex a message from the app.",
  };
}
