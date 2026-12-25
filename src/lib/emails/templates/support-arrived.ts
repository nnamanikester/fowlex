import { type Built } from "./shared";

/** To Fowlex's support inbox: a business asked for help, with everything attached. */
export function supportArrived(p: {
  number: string;
  business: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  page: string;
  topic: string;
  message: string;
  link: string;
}): Built {
  return {
    subject: `${p.number}: ${p.topic} from ${p.business}`,
    preheader: p.message.slice(0, 120),
    title: `A message from ${p.business}`,
    blocks: [
      {
        kind: "summary",
        rows: [
          { label: "From", value: `${p.name} (${p.role})` },
          { label: "Email", value: p.email },
          { label: "Plan", value: p.plan || "None" },
          { label: "Page", value: p.page || "Not known" },
          { label: "About", value: p.topic },
        ],
      },
      { kind: "note", tone: "info", text: p.message },
      { kind: "button", label: "Answer it in the console", href: p.link },
    ],
    reason: "You get this as Fowlex's support inbox.",
  };
}
