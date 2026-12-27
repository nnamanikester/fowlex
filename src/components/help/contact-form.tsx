"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, CloudOff, Mail, MessageCircle, Send } from "lucide-react";

import { useBusinessName, useSupportContacts } from "./help-menu";
import {
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowProgress,
  FlowStep,
  MoreDetail,
  Question,
  useFlow,
} from "@/components/flow";
import { DrawnTick } from "@/components/onboarding/motion";
import { LinkButton } from "@/components/ui/button";
import { FileDrop } from "@/components/ui/file-drop";
import { Textarea } from "@/components/ui/input";
import { asProblem } from "@/lib/auth/client";
import { isOffline } from "@/lib/offline/online";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { mailtoHref, whatsappHref } from "@/lib/help/contact-links";
import { shrinkImage } from "@/lib/upload-client";
import { useWorkspace } from "@/lib/workspace";
import { SUPPORT_TOPIC_KEYS, SUPPORT_TOPICS, type SupportTopic } from "@/lib/help/support-topics";

/** The message was kept on this phone, to send when there's a signal. */
const ON_PHONE = "on-phone";

const ORDER = ["topic", "message"] as const;

/** The topic in the sentence: "Send Fowlex a message about something that isn't working." */
const TOPIC_WORDS: Record<SupportTopic, string> = {
  question: "a question about using Fowlex",
  problem: "something that isn't working",
  money: "money, payments or the wallet",
  billing: "your Fowlex plan or bill",
  idea: "an idea to make Fowlex better",
  other: "something else",
};

/**
 * "Send us a message", as a short flow (docs/flows.md): what it's about (plain choices, a tap), then
 * the message with the sentence to confirm, a screenshot under "Add a screenshot" if it helps.
 * Who they are, the business, its plan and the page they came from go with it on their own, so
 * nobody has to explain. WhatsApp and email sit above it when Fowlex has set them.
 */
export function ContactForm({ from }: { from: string }) {
  const { me } = useWorkspace();
  const contacts = useSupportContacts();
  const business = useBusinessName();
  const [topic, setTopic] = React.useState<SupportTopic | null>(null);
  const [message, setMessage] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const [sent, setSent] = React.useState<string | null>(null);
  const [shotOpen, setShotOpen] = React.useState(false);
  const [requestId] = useRequestId();
  const flow = useFlow(ORDER);
  const error = (field: string) => (problem?.field === field ? problem.message : null);

  const send = async () => {
    if (!topic) return flow.go("topic");
    // A screenshot goes up on its own: with no signal the message can wait on the phone without it.
    if (files[0] && isOffline())
      return setProblem({
        message:
          "A screenshot goes up with a signal. Take it off to keep the message on this phone, or send it once you're online.",
        field: "screenshot",
      });
    setBusy(true);
    setProblem(null);
    try {
      let screenshot: { url: string; name: string } | null = null;
      if (files[0]) {
        const body = new FormData();
        body.set("file", await shrinkImage(files[0]));
        const response = await fetch("/api/help/support/screenshot", { method: "POST", body });
        const json = await response.json().catch(() => ({}));
        if (!response.ok)
          throw {
            status: response.status,
            code: "upload",
            message: json?.error?.message ?? "The screenshot didn't upload.",
            field: "screenshot",
          };
        screenshot = json;
      }
      const done = await sendOrKeep<{ thread: { number: string } }>(
        "/api/help/support",
        { topic, message, page: from, screenshot },
        { requestId, label: "Your message to Fowlex", farm: null },
      );
      setSent(done.queued ? ON_PHONE : done.result.thread.number);
    } catch (err) {
      const failure = asProblem(err);
      setProblem(failure);
      if (failure.field === "screenshot") setShotOpen(true);
    } finally {
      setBusy(false);
    }
  };

  if (sent === ON_PHONE)
    return (
      <div className="mx-auto max-w-xl py-6 text-center">
        <span className="ob-pop mx-auto grid size-14 place-items-center rounded-full bg-warning-subtle text-warning-fg">
          <CloudOff className="size-7" aria-hidden />
        </span>
        <h1 className="mt-5 text-[1.75rem] font-black tracking-tight text-fg-heading">Saved on this phone</h1>
        <p className="mx-auto mt-2 max-w-sm text-[15px] leading-6 text-fg-muted">
          Your message sends by itself when you&apos;re online. We&apos;ll answer by email to{" "}
          <strong className="text-fg">{me.email}</strong>.
        </p>
        <div className="mt-6 flex justify-center">
          <LinkButton href={from || "/"}>Back to where you were</LinkButton>
        </div>
      </div>
    );
  if (sent)
    return (
      <div className="mx-auto max-w-xl py-6 text-center">
        <span className="ob-pop mx-auto grid size-14 place-items-center rounded-full bg-success-subtle text-success">
          <DrawnTick className="size-7" />
        </span>
        <h1 className="mt-5 text-[1.75rem] font-black tracking-tight text-fg-heading">Message sent</h1>
        <p className="mx-auto mt-2 max-w-sm text-[15px] leading-6 text-fg-muted">
          We&apos;ll answer by email to <strong className="text-fg">{me.email}</strong>, usually within a working day.
          Your reference is <strong className="num text-fg">{sent}</strong>.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <LinkButton href="/help/messages" variant="secondary">
            Your messages
          </LinkButton>
          <LinkButton href={from || "/"}>Back to where you were</LinkButton>
        </div>
      </div>
    );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/help"
        className="focus-ring inline-flex items-center gap-1 rounded-md text-sm font-semibold text-brand-fg"
      >
        <ChevronLeft className="size-4" aria-hidden />
        Help
      </Link>
      <header className="ob-enter-rise space-y-1">
        <h1 className="text-[1.75rem] font-black leading-tight tracking-tight text-fg-heading">Talk to Fowlex</h1>
        <p className="text-base text-fg-muted">
          A real person reads every message and answers by email, usually within a working day.
        </p>
      </header>

      {(contacts.whatsapp || contacts.email) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {contacts.whatsapp && (
            <a
              href={whatsappHref(contacts.whatsapp, business)}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring ob-press flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-card hover:border-line-strong"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-success-subtle text-success-fg">
                <MessageCircle className="size-5" aria-hidden />
              </span>
              <span>
                <span className="block font-bold text-fg-heading">Chat on WhatsApp</span>
                <span className="block text-sm text-fg-muted">Quickest for a short question</span>
              </span>
            </a>
          )}
          {contacts.email && (
            <a
              href={mailtoHref(contacts.email, business)}
              className="focus-ring ob-press flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-card hover:border-line-strong"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-brand-subtle text-brand-fg">
                <Mail className="size-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block font-bold text-fg-heading">Email us</span>
                <span className="block truncate text-sm text-fg-muted">{contacts.email}</span>
              </span>
            </a>
          )}
        </div>
      )}

      <section
        aria-labelledby="send-us-a-message"
        className="ob-scope space-y-5 rounded-xl border border-line bg-surface p-5 shadow-card sm:p-6"
      >
        <h2 id="send-us-a-message" className="text-lg font-bold text-fg-heading">
          Send us a message
        </h2>
        <FlowProgress index={flow.index} count={ORDER.length} />
        <FlowStep id={flow.at} order={ORDER}>
          {flow.at === "topic" ? (
            <Question title="What's it about?">
              <ChoiceStep
                options={SUPPORT_TOPIC_KEYS.map((key) => ({ value: key, title: SUPPORT_TOPICS[key] }))}
                value={topic}
                onChoose={(key) => {
                  setTopic(key);
                  setProblem(null);
                  flow.go("message");
                }}
              />
            </Question>
          ) : (
            <Question title="What happened?" hint="What were you trying to do, and what happened?">
              <div className="space-y-5">
                <label htmlFor="support-message" className="sr-only">
                  Your message
                </label>
                <Textarea
                  id="support-message"
                  rows={6}
                  autoFocus
                  aria-invalid={error("message") ? true : undefined}
                  value={message}
                  onChange={(e) => {
                    setProblem(null);
                    setMessage(e.target.value);
                  }}
                  className="text-lg sm:text-lg"
                />
                {topic && (
                  <ConfirmSentence>
                    Send Fowlex a message about {TOPIC_WORDS[topic]}. We answer by email to {me.email}.
                  </ConfirmSentence>
                )}
                <MoreDetail label="Add a screenshot" open={shotOpen} onOpenChange={setShotOpen}>
                  <FileDrop
                    files={files}
                    onChange={(f) => setFiles(f.slice(-1))}
                    label="Add a screenshot"
                    hint="A picture, up to 5 MB"
                    accept="image/*"
                    maxSizeMB={5}
                    multiple={false}
                  />
                </MoreDetail>
                <p className="text-sm text-fg-subtle">
                  We&apos;ll see who you are, your business, its plan{from ? " and the page you were on" : ""}, so you
                  don&apos;t have to explain.
                </p>
              </div>
            </Question>
          )}
        </FlowStep>
        <FlowBar
          onBack={flow.back}
          busy={busy}
          problem={problem?.message}
          primary={
            flow.at === "message"
              ? {
                  label: "Send message",
                  icon: <Send className="size-4" aria-hidden />,
                  onClick: () => void send(),
                  loading: busy,
                }
              : null
          }
        />
      </section>
    </div>
  );
}
