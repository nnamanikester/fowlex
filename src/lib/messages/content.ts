/**
 * What a message from Fowlex says, as the app shows it and the console previews it (client-safe):
 * the same shape reaches both, so the preview is the message as people will see it.
 */

export type Picture = { url: string; alt: string };
export type Slide = { image: Picture | null; title: string; body: string };
export type MessageLink = { label: string; href: string };

export type MessageContent = {
  kind: "news" | "notice";
  title: string;
  body: string;
  slides: Slide[];
  image: Picture | null;
  link: MessageLink | null;
};

/** A message as the app gets it: its content, and when it started. */
export type AppMessage = MessageContent & { id: string; at: string };

/**
 * Where a notice's link may go: a path in the app (as the screens list names them), or an https
 * address. Nothing else, so a message can't send anyone somewhere unsafe.
 */
export function safeLink(href: string) {
  const h = href.trim();
  if (/^\/(?!\/)[\w\-./?=&%#]*$/.test(h)) return h;
  try {
    const u = new URL(h);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Screens a notice's link can open, by name: no paths to remember. */
export const LINK_SCREENS: { href: string; label: string }[] = [
  { href: "/", label: "Overview" },
  { href: "/batches", label: "Batches" },
  { href: "/log", label: "Daily log" },
  { href: "/inventory", label: "Store" },
  { href: "/sales", label: "Sales" },
  { href: "/invoices", label: "Invoices" },
  { href: "/expenses", label: "Expenses" },
  { href: "/wallet", label: "Wallet" },
  { href: "/reports", label: "Reports" },
  { href: "/settings/billing", label: "Plan and billing" },
  { href: "/settings", label: "Settings" },
  { href: "/help", label: "Help centre" },
];

/** A link opens inside the app when it's a path; otherwise in a new tab. */
export const isInApp = (href: string) => href.startsWith("/");
