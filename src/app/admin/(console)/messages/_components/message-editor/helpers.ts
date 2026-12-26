"use client";

import { type MessageContent, type Picture } from "@/lib/messages/content";
import type { MessageDetail } from "@/lib/messages/service";
import { shrinkImage } from "@/lib/upload-client";

export const MAX_SLIDES = 6;
type Audience = {
  kind: "everyone" | "plans" | "states" | "businesses";
  planKeys: string[];
  states: string[];
  businesses: { id: string; name: string }[];
  people: "owners" | "everyone";
};
export type Draft = MessageContent & {
  audience: Audience;
  startsLater: boolean;
  startsAt: string;
  endsAt: string;
  email: boolean;
};
export type Problem = { message: string; field?: string };

/** A moment as the Lagos time box shows it, and back (Lagos is UTC+1 all year). */
export const lagosInput = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 3_600_000).toISOString().slice(0, 16) : "";
export const fromLagosInput = (v: string) => (v ? new Date(`${v}:00+01:00`).toISOString() : null);

export const blank = (): Draft => ({
  kind: "news",
  title: "",
  body: "",
  slides: [{ image: null, title: "", body: "" }],
  image: null,
  link: null,
  audience: { kind: "everyone", planKeys: [], states: [], businesses: [], people: "everyone" },
  startsLater: false,
  startsAt: "",
  endsAt: "",
  email: false,
});

export const draftOf = (m: MessageDetail): Draft => ({
  kind: m.kind,
  title: m.title,
  body: m.body,
  slides: m.slides.length ? m.slides : [{ image: null, title: "", body: "" }],
  image: m.image,
  link: m.link,
  audience: { ...m.audience },
  startsLater: m.state === "draft" ? Date.parse(m.startsAt) > Date.now() + 60_000 : m.state === "scheduled",
  startsAt: lagosInput(m.startsAt),
  endsAt: lagosInput(m.endsAt),
  email: m.email,
});

/** What's sent: the draft in the service's words. */
export const bodyOf = (d: Draft) => ({
  kind: d.kind,
  title: d.title,
  ...(d.kind === "news"
    ? { slides: d.slides }
    : { body: d.body, image: d.image, link: d.link && d.link.href ? d.link : null }),
  audience: {
    kind: d.audience.kind,
    planKeys: d.audience.planKeys,
    states: d.audience.states,
    businessIds: d.audience.businesses.map((b) => b.id),
    people: d.audience.people,
  },
  startsAt: d.startsLater ? fromLagosInput(d.startsAt) : null,
  endsAt: fromLagosInput(d.endsAt),
  email: d.email,
});

/** Uploads a picture (shrunk first): its address, or a refusal in words. */
export async function upload(file: File): Promise<Picture> {
  const form = new FormData();
  form.set("file", await shrinkImage(file));
  const response = await fetch("/api/announcements/images", { method: "POST", body: form });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json?.error?.message ?? "The picture didn't upload. Try again.");
  return { url: json.url as string, alt: "" };
}
