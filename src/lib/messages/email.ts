import type { MessageContent } from "./content";
import type { Built } from "@/lib/emails/templates";

/**
 * A message from Fowlex as an email (client-safe: the console's editor previews it with the same
 * layout every email uses): What's new as its slides, each picture then title then words; a notice
 * as its picture and words; then its link, or the way into Fowlex. `pixel` counts the opens.
 */
export function emailOf(m: MessageContent, name: string, origin: string, pixel?: string): Built {
  const paragraphs = (t: string) =>
    t
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => ({ kind: "text" as const, text: p }));
  const abs = (u: string) => (u.startsWith("/") ? `${origin}${u}` : u);
  const blocks: Built["blocks"] =
    m.kind === "news"
      ? m.slides.flatMap((s) => [
          ...(s.image ? [{ kind: "image" as const, src: abs(s.image.url), alt: s.image.alt || s.title }] : []),
          { kind: "text" as const, text: `**${s.title}**` },
          ...paragraphs(s.body),
        ])
      : [
          ...(m.image ? [{ kind: "image" as const, src: abs(m.image.url), alt: m.image.alt || m.title }] : []),
          ...paragraphs(m.body),
        ];
  return {
    subject: m.kind === "news" ? `New in Fowlex: ${m.title}` : m.title,
    preheader: (m.kind === "news" ? m.slides.map((s) => s.title).join(" · ") : m.body).slice(0, 120),
    title: m.title,
    greeting: `Hello ${name.trim().split(/\s+/)[0] || "there"},`,
    blocks: [
      ...blocks,
      m.link
        ? { kind: "button", label: m.link.label, href: abs(m.link.href) }
        : { kind: "button", label: "Open Fowlex", href: origin },
    ],
    reason: "You get this as someone on a business on Fowlex.",
    ...(pixel && { pixel }),
  };
}
