import "server-only";

import { Types } from "mongoose";

import { type MessageContent, safeLink, type Slide } from "../content";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { ANNOUNCEMENT_KINDS, AnnouncementModel, AUDIENCE_PEOPLE, AUDIENCES, MAX_SLIDES } from "@/models/announcement";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";

import { messageDetail } from "./desk";
import { emailPeople } from "./emails";
import { type Audience, type Doc, contentOf, stateOf } from "./state";
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const dateOf = (v: unknown, field: string) => {
  if (v == null || v === "") return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new HttpError(400, "invalid", "Choose a date and time.", field);
  return d;
};

const pictureOf = (v: unknown, field: string) => {
  if (v == null || v === "") return null;
  const p = v as { url?: unknown; alt?: unknown };
  const url = text(p.url);
  if (!/^\/api\/public\/messages\/images\/[0-9a-f-]{36}$/.test(url))
    throw new HttpError(400, "invalid", "Upload the picture again.", field);
  return { url, alt: text(p.alt).slice(0, 200) };
};

export async function audienceInput(input: Record<string, unknown>): Promise<Audience> {
  const a = (input.audience ?? input) as Record<string, unknown>;
  const kind = a.kind as Audience["kind"];
  if (!AUDIENCES.includes(kind)) throw new HttpError(400, "invalid", "Choose who it's for.", "audience");
  const people = (a.people ?? "everyone") as Audience["people"];
  if (!AUDIENCE_PEOPLE.includes(people))
    throw new HttpError(400, "invalid", "Choose the owners or everyone on the team.", "people");
  const strings = (v: unknown) =>
    Array.isArray(v)
      ? [
          ...new Set(
            v
              .filter((x): x is string => typeof x === "string")
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        ]
      : [];
  const out: Audience = { kind, planKeys: [], states: [], businessIds: [], people };
  if (kind === "plans") {
    out.planKeys = strings(a.planKeys);
    if (
      !out.planKeys.length ||
      (await PlanModel.countDocuments({ key: { $in: out.planKeys }, current: true })) < out.planKeys.length
    )
      throw new HttpError(400, "invalid", "Choose at least one plan.", "planKeys");
  } else if (kind === "states") {
    out.states = strings(a.states);
    if (!out.states.length) throw new HttpError(400, "invalid", "Choose at least one state.", "states");
  } else if (kind === "businesses") {
    const ids = strings(a.businessIds).filter((x) => Types.ObjectId.isValid(x));
    const found = await BusinessModel.countDocuments({ _id: { $in: ids } }).setOptions(ALL_BUSINESSES);
    if (!ids.length || found < ids.length)
      throw new HttpError(400, "invalid", "Choose at least one business.", "businessIds");
    out.businessIds = ids.map((x) => new Types.ObjectId(x));
  }
  return out;
}

/** Checks a message's words, pictures and link; a 400 on the first field that's wrong. */
function contentInput(input: Record<string, unknown>) {
  const kind = input.kind as MessageContent["kind"];
  if (!ANNOUNCEMENT_KINDS.includes(kind)) throw new HttpError(400, "invalid", "Choose What's new or a notice.", "kind");
  const title = text(input.title);
  if (!title || title.length > 120)
    throw new HttpError(400, "invalid", "Give it a title (120 characters at most).", "title");
  const body = text(input.body);
  if (body.length > 2000) throw new HttpError(400, "invalid", "Keep it under 2,000 characters.", "body");
  let slides: Slide[] = [];
  let image = null;
  let link = null;
  if (kind === "news") {
    const given = Array.isArray(input.slides) ? input.slides : [];
    if (!given.length || given.length > MAX_SLIDES)
      throw new HttpError(400, "invalid", `Give it 1 to ${MAX_SLIDES} slides.`, "slides");
    slides = given.map((raw, i) => {
      const s = (raw ?? {}) as Record<string, unknown>;
      const t = text(s.title);
      if (!t || t.length > 80)
        throw new HttpError(400, "invalid", "Give each slide a short title.", `slides.${i}.title`);
      const b = text(s.body);
      if (b.length > 400)
        throw new HttpError(400, "invalid", "Keep each slide under 400 characters.", `slides.${i}.body`);
      return { image: pictureOf(s.image, `slides.${i}.image`), title: t, body: b };
    });
  } else {
    if (!body) throw new HttpError(400, "invalid", "Write the notice.", "body");
    image = pictureOf(input.image, "image");
    if (input.link) {
      const l = input.link as Record<string, unknown>;
      const label = text(l.label);
      const href = safeLink(text(l.href));
      if (!label || label.length > 40)
        throw new HttpError(400, "invalid", "Give the link a short label.", "link.label");
      if (!href) throw new HttpError(400, "invalid", "Choose a screen, or an https address.", "link.href");
      link = { label, href };
    }
  }
  return { kind, title, body, slides, image, link };
}

function scheduleInput(input: Record<string, unknown>, now: Date) {
  const startsAt = dateOf(input.startsAt, "startsAt") ?? now;
  const endsAt = dateOf(input.endsAt, "endsAt");
  if (endsAt && (endsAt <= startsAt || endsAt <= now))
    throw new HttpError(400, "invalid", "End it after it starts, or leave it until taken down.", "endsAt");
  return { startsAt, endsAt };
}

/**
 * Saves a message (messages.send, audited): a new one, or changes to one (a draft, or one already
 * published: its content, audience and end; its start too while it's still to come). `publish:
 * true` publishes it now (it shows from its start; an email asked for goes when it starts).
 */
export async function saveMessage(
  id: string | null,
  input: Record<string, unknown>,
  { origin }: { origin: string },
  now = new Date(),
) {
  await connectDb();
  const admin = currentAdmin()!;
  return asPlatform(async () => {
    const before = id ? (Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null) : null;
    if (id && !before) throw new HttpError(404, "not_found", "That message isn't here.");
    if (before && stateOf(before, now) === "ended")
      throw new HttpError(409, "ended", "It has ended: duplicate it to send it again.");
    const content = contentInput(input);
    const audience = await audienceInput(input);
    const schedule = scheduleInput(input, now);
    const started = before?.publishedAt && before.startsAt <= now;
    const startsAt = started ? before!.startsAt : schedule.startsAt;
    const publish = input.publish === true || !!before?.publishedAt;
    const values = {
      ...content,
      audience,
      startsAt,
      endsAt: schedule.endsAt,
      email: input.email === true && !before?.emailedAt ? true : (before?.email ?? false) || input.email === true,
      publishedAt: before?.publishedAt ?? (publish ? now : null),
    };
    const saved = await adminAction(
      {
        action: "messages.send",
        kind: !before ? (publish ? "publish" : "draft") : !before.publishedAt && publish ? "publish" : "edit",
        target: { type: "announcement", ...(before && { id: before._id }) },
        before: before && { title: before.title, state: stateOf(before, now), audience: before.audience },
        after: (m: { _id: Types.ObjectId }) => ({
          id: String(m._id),
          title: values.title,
          state: stateOf(values, now),
          audience,
        }),
      },
      async (session) => {
        if (before) {
          await AnnouncementModel.updateOne({ _id: before._id }, { $set: values }, { session });
          return { _id: before._id };
        }
        const [m] = await AnnouncementModel.create([{ ...values, by: admin.id, byName: admin.name }], { session });
        return { _id: m._id };
      },
    );
    if (values.publishedAt && values.email && values.startsAt <= now) await emailPeople(saved._id, origin);
    return messageDetail(String(saved._id), now);
  });
}

/** Takes a live or scheduled message down now (messages.send, a reason, audited): it shows no more. */
export async function takeDown(id: string, input: Record<string, unknown>, now = new Date()) {
  const reason = text(input.reason);
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  await connectDb();
  return asPlatform(async () => {
    const m = Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null;
    if (!m) throw new HttpError(404, "not_found", "That message isn't here.");
    const state = stateOf(m, now);
    if (state !== "live" && state !== "scheduled")
      throw new HttpError(409, "not_showing", "It isn't showing or due to.");
    await adminAction(
      {
        action: "messages.send",
        kind: "end",
        target: { type: "announcement", id },
        reason,
        before: { title: m.title, state },
      },
      (session) => AnnouncementModel.updateOne({ _id: m._id }, { $set: { endedAt: now } }, { session }),
    );
    return messageDetail(id, now);
  });
}

/** A copy of a message as a new draft (audited), to send again or to start from. */
export async function duplicateMessage(id: string, now = new Date()) {
  await connectDb();
  const admin = currentAdmin()!;
  return asPlatform(async () => {
    const m = Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null;
    if (!m) throw new HttpError(404, "not_found", "That message isn't here.");
    const copy = await adminAction(
      {
        action: "messages.send",
        kind: "duplicate",
        target: { type: "announcement", id },
        after: (c: { id: string }) => c,
      },
      async (session) => {
        const [c] = await AnnouncementModel.create(
          [
            {
              ...contentOf(m),
              title: `${m.title} (copy)`.slice(0, 120),
              audience: m.audience,
              startsAt: now,
              email: m.email,
              copiedFrom: m._id,
              by: admin.id,
              byName: admin.name,
            },
          ],
          { session },
        );
        return { id: String(c._id) };
      },
    );
    return messageDetail(copy.id, now);
  });
}

/** Deletes a draft (audited). Anything published keeps its history: take it down instead. */
export async function deleteDraft(id: string) {
  await connectDb();
  return asPlatform(async () => {
    const m = Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null;
    if (!m) throw new HttpError(404, "not_found", "That message isn't here.");
    if (m.publishedAt) throw new HttpError(409, "published", "It was published: take it down instead.");
    await adminAction(
      { action: "messages.send", kind: "delete", target: { type: "announcement", id }, before: { title: m.title } },
      (session) => AnnouncementModel.deleteOne({ _id: m._id }, { session }),
    );
  });
}
