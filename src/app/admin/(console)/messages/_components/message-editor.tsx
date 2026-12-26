"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronLeft, Copy, ImagePlus, Plus, Search, Trash2, X } from "lucide-react";

import { MessagePreview } from "./message-preview";
import { STATE } from "./words";
import { Field, FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { StatCard } from "@/components/kit/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { useCrumb } from "../../../_components/crumb";
import { useBusinessSearch } from "../../../_components/use-business-search";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { LINK_SCREENS, type MessageContent, type Picture, type Slide } from "@/lib/messages/content";
import type { MessageDetail } from "@/lib/messages/service";
import { shrinkImage } from "@/lib/upload-client";
import { cn } from "@/lib/utils";

const MAX_SLIDES = 6;
type Audience = {
  kind: "everyone" | "plans" | "states" | "businesses";
  planKeys: string[];
  states: string[];
  businesses: { id: string; name: string }[];
  people: "owners" | "everyone";
};
type Draft = MessageContent & {
  audience: Audience;
  startsLater: boolean;
  startsAt: string;
  endsAt: string;
  email: boolean;
};
type Choices = { plans: { key: string; name: string }[]; states: string[] };
type Problem = { message: string; field?: string };

/** A moment as the Lagos time box shows it, and back (Lagos is UTC+1 all year). */
export const lagosInput = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 3_600_000).toISOString().slice(0, 16) : "";
export const fromLagosInput = (v: string) => (v ? new Date(`${v}:00+01:00`).toISOString() : null);

const blank = (): Draft => ({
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

const draftOf = (m: MessageDetail): Draft => ({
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
const bodyOf = (d: Draft) => ({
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
async function upload(file: File): Promise<Picture> {
  const form = new FormData();
  form.set("file", await shrinkImage(file));
  const response = await fetch("/api/announcements/images", { method: "POST", body: form });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json?.error?.message ?? "The picture didn't upload. Try again.");
  return { url: json.url as string, alt: "" };
}

/**
 * Writing a message (the messages redo, 7.11): What's new as slides (each a picture uploaded here,
 * a title and a line or two; added, moved and removed), or a notice (words, a picture, a link to a
 * screen or a web address); who it's for, counted as it's chosen; when it shows and whether it's
 * emailed; and beside it, the message as people will see it on a phone, a computer and in email.
 * Saved as a draft, published or scheduled, taken down, duplicated; with what people did once it's out.
 */
export function MessageEditor({ id }: { id: string | null }) {
  const router = useRouter();
  const [loaded, setLoaded] = React.useState<MessageDetail | null>(null);
  const [draft, setDraft] = React.useState<Draft>(blank);
  const [choices, setChoices] = React.useState<Choices>({ plans: [], states: [] });
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [reach, setReach] = React.useState<{ businesses: number; people: number } | null>(null);
  const [ending, setEnding] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  useCrumb(id ? loaded?.title : "New message");

  React.useEffect(() => {
    let live = true;
    authRequest<{ choices: Choices }>("/api/announcements?size=5", "GET")
      .then((r) => live && setChoices(r.choices))
      .catch(() => undefined);
    if (id)
      authRequest<{ message: MessageDetail }>(`/api/announcements/${id}`, "GET")
        .then((r) => {
          if (!live) return;
          setLoaded(r.message);
          setDraft(draftOf(r.message));
        })
        .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [id]);

  // Who it reaches, counted a moment after the choice settles.
  const audienceKey = JSON.stringify(bodyOf(draft).audience);
  React.useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      authRequest<{ businesses: number; people: number }>(
        "/api/announcements/audience",
        "POST",
        JSON.parse(audienceKey),
      )
        .then((r) => live && setReach(r))
        .catch(() => live && setReach(null));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [audienceKey]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const setSlide = (i: number, s: Partial<Slide>) =>
    setDraft((d) => ({ ...d, slides: d.slides.map((x, j) => (j === i ? { ...x, ...s } : x)) }));
  const move = (i: number, by: number) =>
    setDraft((d) => {
      const slides = [...d.slides];
      const [s] = slides.splice(i, 1);
      slides.splice(i + by, 0, s);
      return { ...d, slides };
    });
  const error = (field: string) => (problem?.field === field ? problem.message : null);

  const state = loaded?.state ?? "draft";
  const published = state !== "draft";
  const ended = state === "ended";

  const save = async (publish: boolean) => {
    setBusy(publish ? "publish" : "save");
    setProblem(null);
    try {
      const body = { ...bodyOf(draft), publish };
      const r = id
        ? await authRequest<{ message: MessageDetail }>(`/api/announcements/${id}`, "PATCH", body)
        : await authRequest<{ message: MessageDetail }>("/api/announcements", "POST", body);
      setLoaded(r.message);
      setDraft(draftOf(r.message));
      done(
        !publish
          ? published
            ? "Changes saved"
            : "Draft saved"
          : r.message.state === "scheduled"
            ? "Scheduled"
            : "Published: it's showing now",
      );
      if (!id) router.replace(`/messages/${r.message.id}`);
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(null);
    }
  };

  if (failure) return <FormAlert title={failure.message} />;
  if (id && !loaded) return <DetailSkeleton />;

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          href="/messages"
          className="focus-ring inline-flex items-center gap-1 rounded-md text-sm font-semibold text-brand-fg"
        >
          <ChevronLeft className="size-4" aria-hidden /> Messages
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-fg-heading [overflow-wrap:anywhere]">
              {loaded?.title || (draft.kind === "news" ? "New What's new" : "New notice")}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
              <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>
              {loaded && <span>{loaded.audience.words}</span>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {loaded && (
              <Button
                variant="ghost"
                loading={busy === "copy"}
                onClick={async () => {
                  setBusy("copy");
                  try {
                    const r = await authRequest<{ message: MessageDetail }>(
                      `/api/announcements/${loaded.id}/duplicate`,
                      "POST",
                    );
                    done("Copied as a new draft");
                    router.push(`/messages/${r.message.id}`);
                  } catch (e) {
                    setProblem(asProblem(e));
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                <Copy aria-hidden /> Duplicate
              </Button>
            )}
            {loaded && !published && (
              <Button variant="ghost" onClick={() => setRemoving(true)}>
                <Trash2 aria-hidden /> Delete draft
              </Button>
            )}
            {(state === "live" || state === "scheduled") && (
              <Button variant="danger" onClick={() => setEnding(true)}>
                Take it down
              </Button>
            )}
            {!ended && (
              <Button variant="secondary" loading={busy === "save"} onClick={() => void save(false)}>
                {published ? "Save changes" : "Save draft"}
              </Button>
            )}
            {!published && (
              <Button loading={busy === "publish"} onClick={() => void save(true)}>
                {draft.startsLater ? "Schedule" : "Publish now"}
              </Button>
            )}
          </div>
        </div>
      </div>

      {loaded && published && (
        <section aria-label="What people did" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatCard
            label="Reaches"
            value={loaded.reach.people.toLocaleString("en-NG")}
            hint={`${loaded.reach.businesses} businesses`}
          />
          <StatCard label="Seen" value={loaded.stats.seen.toLocaleString("en-NG")} />
          <StatCard label="Put away" value={loaded.stats.dismissed.toLocaleString("en-NG")} />
          <StatCard label="Clicked" value={loaded.stats.clicked.toLocaleString("en-NG")} />
          <StatCard
            label="Emailed"
            value={loaded.stats.emailedTo.toLocaleString("en-NG")}
            hint={loaded.email ? undefined : "Not emailed"}
          />
          <StatCard label="Emails opened" value={loaded.stats.emailsOpened.toLocaleString("en-NG")} />
        </section>
      )}
      {problem && !problem.field && <FormAlert title={problem.message} />}
      {ended && <FormAlert title="It has ended, so it can't change. Duplicate it to send it again." />}

      {/* One column that can shrink on a phone: the 390px phone preview mustn't widen the page. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <fieldset disabled={ended} className="min-w-0 space-y-6">
          <Section title="What it says">
            <Segmented
              label="Kind"
              value={draft.kind}
              onChange={(k) => !published && set("kind", k)}
              options={[
                { value: "news", label: "What's new" },
                { value: "notice", label: "Notice" },
              ]}
            />
            <Field
              id="msg-title"
              label="Title"
              hint={draft.kind === "news" ? "What the team calls it; the email's subject." : "The banner's heading."}
              error={error("title")}
            >
              {(a11y) => (
                <Input {...a11y} value={draft.title} maxLength={120} onChange={(e) => set("title", e.target.value)} />
              )}
            </Field>

            {draft.kind === "news" ? (
              <ol aria-label="Slides" className="space-y-4">
                {draft.slides.map((s, i) => (
                  <li
                    key={i}
                    aria-label={`Slide ${i + 1}`}
                    className="space-y-3 rounded-xl border border-line bg-surface-subtle/60 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-fg-heading">Slide {i + 1}</p>
                      <div className="flex gap-1">
                        <IconButton label={`Move slide ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                          <ArrowUp className="size-4" aria-hidden />
                        </IconButton>
                        <IconButton
                          label={`Move slide ${i + 1} down`}
                          disabled={i === draft.slides.length - 1}
                          onClick={() => move(i, 1)}
                        >
                          <ArrowDown className="size-4" aria-hidden />
                        </IconButton>
                        <IconButton
                          label={`Remove slide ${i + 1}`}
                          disabled={draft.slides.length === 1}
                          onClick={() =>
                            set(
                              "slides",
                              draft.slides.filter((_, j) => j !== i),
                            )
                          }
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </IconButton>
                      </div>
                    </div>
                    <PictureField
                      id={`slide-${i}-image`}
                      picture={s.image}
                      onChange={(image) => setSlide(i, { image })}
                      onProblem={(message) => setProblem({ message, field: `slides.${i}.image` })}
                      error={error(`slides.${i}.image`)}
                    />
                    <Field id={`slide-${i}-title`} label="Slide title" error={error(`slides.${i}.title`)}>
                      {(a11y) => (
                        <Input
                          {...a11y}
                          value={s.title}
                          maxLength={80}
                          onChange={(e) => setSlide(i, { title: e.target.value })}
                        />
                      )}
                    </Field>
                    <Field id={`slide-${i}-body`} label="A line or two" error={error(`slides.${i}.body`)}>
                      {(a11y) => (
                        <Textarea
                          {...a11y}
                          rows={2}
                          maxLength={400}
                          value={s.body}
                          onChange={(e) => setSlide(i, { body: e.target.value })}
                        />
                      )}
                    </Field>
                  </li>
                ))}
                {error("slides") && <FormAlert title={error("slides")!} />}
                {draft.slides.length < MAX_SLIDES && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => set("slides", [...draft.slides, { image: null, title: "", body: "" }])}
                  >
                    <Plus aria-hidden /> Add a slide
                  </Button>
                )}
              </ol>
            ) : (
              <>
                <Field id="msg-body" label="The notice" error={error("body")}>
                  {(a11y) => (
                    <Textarea
                      {...a11y}
                      rows={4}
                      maxLength={2000}
                      value={draft.body}
                      onChange={(e) => set("body", e.target.value)}
                    />
                  )}
                </Field>
                <PictureField
                  id="notice-image"
                  picture={draft.image}
                  onChange={(image) => set("image", image)}
                  onProblem={(message) => setProblem({ message, field: "image" })}
                  error={error("image")}
                />
                <LinkField
                  link={draft.link}
                  onChange={(link) => set("link", link)}
                  error={error("link.href") ?? error("link.label")}
                />
              </>
            )}
          </Section>

          <Section title="Who it's for">
            <Segmented
              label="Businesses"
              // Four choices are wider than a phone's card: they scroll inside it rather than past it.
              className="max-w-full overflow-x-auto"
              value={draft.audience.kind}
              onChange={(kind) => set("audience", { ...draft.audience, kind })}
              options={[
                { value: "everyone", label: "Every business" },
                { value: "plans", label: "Plans" },
                { value: "states", label: "States" },
                { value: "businesses", label: "Businesses" },
              ]}
            />
            {draft.audience.kind === "plans" && (
              <Choices
                label="Plans"
                options={choices.plans.map((p) => ({ value: p.key, label: p.name }))}
                chosen={draft.audience.planKeys}
                onChange={(planKeys) => set("audience", { ...draft.audience, planKeys })}
                error={error("planKeys")}
              />
            )}
            {draft.audience.kind === "states" && (
              <Choices
                label="States their farms are in"
                options={choices.states.map((s) => ({ value: s, label: s }))}
                chosen={draft.audience.states}
                onChange={(states) => set("audience", { ...draft.audience, states })}
                error={error("states")}
              />
            )}
            {draft.audience.kind === "businesses" && (
              <BusinessPicker
                chosen={draft.audience.businesses}
                onChange={(businesses) => set("audience", { ...draft.audience, businesses })}
                error={error("businessIds")}
              />
            )}
            <Segmented
              label="People"
              value={draft.audience.people}
              onChange={(people) => set("audience", { ...draft.audience, people })}
              options={[
                { value: "everyone", label: "Everyone on the team" },
                { value: "owners", label: "Owners only" },
              ]}
            />
            <p role="status" className="rounded-lg bg-surface-subtle px-3 py-2 text-sm text-fg">
              {reach
                ? `Reaches ${reach.people.toLocaleString("en-NG")} ${reach.people === 1 ? "person" : "people"} in ${reach.businesses.toLocaleString("en-NG")} ${reach.businesses === 1 ? "business" : "businesses"} now.`
                : "Choose who it's for to see how many it reaches."}
            </p>
          </Section>

          <Section title="When">
            <Segmented
              label="Starts"
              value={draft.startsLater ? "later" : "now"}
              onChange={(v) => set("startsLater", v === "later")}
              options={[
                { value: "now", label: published ? "As it is" : "When published" },
                { value: "later", label: "At a time" },
              ]}
            />
            {draft.startsLater && (
              <Field id="msg-starts" label="Starts (Lagos time)" error={error("startsAt")}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="datetime-local"
                    value={draft.startsAt}
                    disabled={state === "live"}
                    onChange={(e) => set("startsAt", e.target.value)}
                  />
                )}
              </Field>
            )}
            <Field id="msg-ends" label="Ends (Lagos time)" hint="Empty: until it's taken down." error={error("endsAt")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  type="datetime-local"
                  value={draft.endsAt}
                  onChange={(e) => set("endsAt", e.target.value)}
                />
              )}
            </Field>
            <label className="flex items-start gap-3 rounded-lg border border-line px-3 py-2.5">
              <ToggleSwitch
                checked={draft.email}
                disabled={!!loaded?.emailedAt}
                onChange={(v) => set("email", v)}
                ariaLabel="Also email them when it starts"
              />
              <span className="text-sm">
                <span className="block font-medium text-fg">Also email them when it starts</span>
                <span className="text-fg-muted">
                  {loaded?.emailedAt
                    ? `Emailed to ${loaded.stats.emailedTo} people.`
                    : "Once, to the same people. A scheduled one is emailed on the morning it starts."}
                </span>
              </span>
            </label>
          </Section>
        </fieldset>

        <div className="min-w-0 xl:sticky xl:top-20 xl:self-start">
          <MessagePreview message={{ ...draft, slides: draft.slides }} email={draft.email} />
        </div>
      </div>

      {loaded && (
        <ConfirmSheet
          open={ending}
          onClose={() => setEnding(false)}
          destructive
          title={`Take down "${loaded.title}"`}
          consequences={[
            "It stops showing in the app at once, for everyone it was for.",
            `What people did stays here: ${loaded.stats.seen} seen, ${loaded.stats.clicked} clicked.`,
            loaded.emailedAt ? "The email already went; it can't be called back." : "No email goes.",
          ]}
          confirmLabel="Take it down"
          onConfirm={async (reason) => {
            const r = await authRequest<{ message: MessageDetail }>(`/api/announcements/${loaded.id}/end`, "POST", {
              reason,
            });
            setLoaded(r.message);
            setEnding(false);
            done("Taken down");
          }}
        />
      )}
      {loaded && (
        <ConfirmSheet
          open={removing}
          onClose={() => setRemoving(false)}
          destructive
          reason={false}
          title="Delete this draft"
          consequences={["It's gone; it was never shown to anyone."]}
          confirmLabel="Delete it"
          onConfirm={async () => {
            await authRequest(`/api/announcements/${loaded.id}`, "DELETE");
            done("Draft deleted");
            router.push("/messages");
          }}
        />
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <h2 className="text-base font-bold text-fg-heading">{title}</h2>
      {children}
    </section>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="focus-ring grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** A picture: upload one (shrunk first), replace or remove it, and say what it shows. */
function PictureField({
  id,
  picture,
  onChange,
  onProblem,
  error,
}: {
  id: string;
  picture: Picture | null;
  onChange: (p: Picture | null) => void;
  onProblem: (message: string) => void;
  error: string | null;
}) {
  const [busy, setBusy] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <input
        ref={input}
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Picture"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          try {
            onChange({ ...(await upload(file)), alt: picture?.alt ?? "" });
          } catch (err) {
            onProblem((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />
      {picture ? (
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- the picture just uploaded */}
          <img
            src={picture.url}
            alt=""
            className="aspect-[16/10] w-32 shrink-0 rounded-lg border border-line object-cover"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <Input
              aria-label="What the picture shows"
              placeholder="What the picture shows"
              value={picture.alt}
              maxLength={200}
              onChange={(e) => onChange({ ...picture, alt: e.target.value })}
            />
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" loading={busy} onClick={() => input.current?.click()}>
                Replace
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
                <X aria-hidden /> Remove picture
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" loading={busy} onClick={() => input.current?.click()}>
          <ImagePlus aria-hidden /> Add a picture
        </Button>
      )}
      <p className="text-xs text-fg-muted">JPEG, PNG or WebP, up to 5 MB. Wide pictures (16:10) fit best.</p>
      {error && <p className="text-sm text-danger-fg">{error}</p>}
    </div>
  );
}

/** A notice's link: none, a screen in the app by name, or a web address. */
function LinkField({
  link,
  onChange,
  error,
}: {
  link: MessageContent["link"];
  onChange: (l: MessageContent["link"]) => void;
  error: string | null;
}) {
  const mode = !link ? "none" : link.href.startsWith("/") ? "screen" : "web";
  return (
    <div className="space-y-3">
      <Segmented
        label="Link"
        value={mode}
        onChange={(m) =>
          onChange(
            m === "none"
              ? null
              : { label: link?.label ?? "", href: m === "screen" ? LINK_SCREENS[0].href : "https://" },
          )
        }
        options={[
          { value: "none", label: "No link" },
          { value: "screen", label: "A screen in the app" },
          { value: "web", label: "A web address" },
        ]}
      />
      {link && (
        <div className="grid gap-3 sm:grid-cols-2">
          {mode === "screen" ? (
            <Field id="link-screen" label="Screen">
              {(a11y) => (
                <select
                  {...a11y}
                  value={link.href}
                  onChange={(e) => onChange({ ...link, href: e.target.value })}
                  className="focus-ring h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm"
                >
                  {LINK_SCREENS.map((s) => (
                    <option key={s.href} value={s.href}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : (
            <Field id="link-href" label="Web address" hint="https only.">
              {(a11y) => (
                <Input {...a11y} value={link.href} onChange={(e) => onChange({ ...link, href: e.target.value })} />
              )}
            </Field>
          )}
          <Field id="link-label" label="Link words" hint={'Like "See the new report".'}>
            {(a11y) => (
              <Input
                {...a11y}
                value={link.label}
                maxLength={40}
                onChange={(e) => onChange({ ...link, label: e.target.value })}
              />
            )}
          </Field>
        </div>
      )}
      {error && <p className="text-sm text-danger-fg">{error}</p>}
    </div>
  );
}

/** Ticks among a few: plans, states. */
function Choices({
  label,
  options,
  chosen,
  onChange,
  error,
}: {
  label: string;
  options: { value: string; label: string }[];
  chosen: string[];
  onChange: (v: string[]) => void;
  error: string | null;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-fg">{label}</legend>
      {options.length ? (
        <div className="flex flex-wrap gap-2">
          {options.map((o) => {
            const on = chosen.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? chosen.filter((x) => x !== o.value) : [...chosen, o.value])}
                className={cn(
                  "focus-ring rounded-full border px-3 py-1 text-sm",
                  on
                    ? "border-brand-line bg-brand-subtle font-semibold text-brand-fg"
                    : "border-line bg-surface text-fg-muted hover:text-fg",
                )}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-fg-muted">None to choose from yet.</p>
      )}
      {error && <p className="text-sm text-danger-fg">{error}</p>}
    </fieldset>
  );
}

/** Named businesses: found by name, owner or email, shown as chips. */
function BusinessPicker({
  chosen,
  onChange,
  error,
}: {
  chosen: { id: string; name: string }[];
  onChange: (b: { id: string; name: string }[]) => void;
  error: string | null;
}) {
  const [q, setQ] = React.useState("");
  const found = useBusinessSearch(q).filter((b) => !chosen.some((c) => c.id === b.id));
  return (
    <div className="space-y-2">
      {chosen.length > 0 && (
        <ul aria-label="Chosen businesses" className="flex flex-wrap gap-2">
          {chosen.map((b) => (
            <li
              key={b.id}
              className="inline-flex items-center gap-1 rounded-full bg-brand-subtle px-3 py-1 text-sm text-brand-fg"
            >
              {b.name}
              <button
                type="button"
                aria-label={`Remove ${b.name}`}
                onClick={() => onChange(chosen.filter((c) => c.id !== b.id))}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Field id="msg-business" label="Add a business">
        {(a11y) => (
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden
            />
            <Input
              {...a11y}
              className="pl-9"
              placeholder="Search by name, owner or email"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        )}
      </Field>
      {found.length > 0 && (
        <ul aria-label="Businesses found" className="divide-y divide-line rounded-xl border border-line">
          {found.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                className="focus-ring w-full px-3 py-2 text-left text-sm hover:bg-surface-subtle"
                onClick={() => {
                  onChange([...chosen, b]);
                  setQ("");
                }}
              >
                {b.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-danger-fg">{error}</p>}
    </div>
  );
}
