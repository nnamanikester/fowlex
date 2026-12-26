import "server-only";

import { type MessageContent } from "../content";
import { type Announcement } from "@/models/announcement";

export type Doc = Announcement;
export type Audience = Announcement["audience"];

export const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export const live = (now: Date) => ({
  publishedAt: { $ne: null },
  startsAt: { $lte: now },
  endedAt: null,
  $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
});

export type MessageState = "draft" | "scheduled" | "live" | "ended";
export const stateOf = (m: Pick<Doc, "publishedAt" | "startsAt" | "endsAt" | "endedAt">, now: Date): MessageState =>
  !m.publishedAt
    ? "draft"
    : m.endedAt || (m.endsAt && m.endsAt <= now)
      ? "ended"
      : m.startsAt > now
        ? "scheduled"
        : "live";

export const contentOf = (m: Doc): MessageContent => ({
  kind: m.kind,
  title: m.title,
  body: m.body ?? "",
  slides: (m.slides ?? []).map((s) => ({
    image: s.image ? { url: s.image.url, alt: s.image.alt ?? "" } : null,
    title: s.title,
    body: s.body ?? "",
  })),
  image: m.image ? { url: m.image.url, alt: m.image.alt ?? "" } : null,
  link: m.link ? { label: m.link.label, href: m.link.href } : null,
});
