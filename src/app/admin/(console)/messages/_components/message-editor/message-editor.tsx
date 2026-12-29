"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { MessagePreview } from "../message-preview";
import { Field, FormAlert } from "@/components/auth";
import { done } from "@/components/kit/notify";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { useCrumb } from "../../../../_components/crumb";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { type Slide } from "@/lib/messages/content";
import type { MessageDetail } from "@/lib/messages/service";

import { BusinessPicker } from "./business-picker";
import { Choices } from "./choices";
import { EditorHeading } from "./editor-heading";
import { EndingSheets } from "./ending-sheets";
import { type Draft, MAX_SLIDES, type Problem, blank, bodyOf, draftOf } from "./helpers";
import { IconButton } from "./icon-button";
import { LinkField } from "./link-field";
import { PictureField } from "./picture-field";
import { Section } from "./section";
import { useReach } from "./use-reach";
import { WhatPeopleDid } from "./what-people-did";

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

  const reach = useReach(draft);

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
      <EditorHeading
        loaded={loaded}
        draft={draft}
        state={state}
        published={published}
        ended={ended}
        busy={busy}
        setBusy={setBusy}
        setProblem={setProblem}
        setRemoving={setRemoving}
        setEnding={setEnding}
        save={save}
      />

      {loaded && published && <WhatPeopleDid loaded={loaded} />}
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
        <EndingSheets
          loaded={loaded}
          ending={ending}
          setEnding={setEnding}
          removing={removing}
          setRemoving={setRemoving}
          setLoaded={setLoaded}
        />
      )}
    </div>
  );
}
