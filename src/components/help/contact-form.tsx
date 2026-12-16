"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Mail, MessageCircle, Paperclip, Send } from "lucide-react";

import { useBusinessName, useSupportContacts } from "./help-menu";
import { Field, FormAlert } from "@/components/auth";
import { DrawnTick, Stagger } from "@/components/onboarding/motion";
import { Button, LinkButton } from "@/components/ui/button";
import { FileDrop } from "@/components/ui/file-drop";
import { Textarea } from "@/components/ui/input";
import { apiRequest, asProblem } from "@/lib/auth/client";
import { mailtoHref, whatsappHref } from "@/lib/help/contact-links";
import { shrinkImage } from "@/lib/upload-client";
import { useWorkspace } from "@/lib/workspace";
import { cn } from "@/lib/utils";
import { SUPPORT_TOPIC_KEYS, SUPPORT_TOPICS, type SupportTopic } from "@/lib/help/support-topics";

/**
 * "Send us a message": what it's about (plain choices), the message, and a screenshot if it helps.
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
  const error = (field: string) => (problem?.field === field ? problem.message : null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic) return setProblem({ message: "Choose what it's about.", field: "topic" });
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
      const { thread } = await apiRequest<{ thread: { number: string } }>("/api/help/support", "POST", {
        topic,
        message,
        page: from,
        screenshot,
      });
      setSent(thread.number);
    } catch (err) {
      setProblem(asProblem(err));
    } finally {
      setBusy(false);
    }
  };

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

      <form
        noValidate
        onSubmit={send}
        className="space-y-5 rounded-xl border border-line bg-surface p-5 shadow-card sm:p-6"
        aria-label="Send us a message"
      >
        <h2 className="text-lg font-bold text-fg-heading">Send us a message</h2>
        {problem && !problem.field && <FormAlert title={problem.message} />}
        <fieldset className="space-y-2" aria-describedby={error("topic") ? "topic-error" : undefined}>
          <legend className="mb-2 text-sm font-semibold text-fg">What&apos;s it about?</legend>
          <Stagger from={0} className="grid gap-2 sm:grid-cols-2">
            {SUPPORT_TOPIC_KEYS.map((key) => (
              <label
                key={key}
                className={cn(
                  "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition-colors",
                  topic === key
                    ? "border-brand bg-brand-subtle text-brand-fg"
                    : "border-line-strong bg-surface text-fg hover:bg-surface-subtle",
                )}
              >
                <input
                  type="radio"
                  name="topic"
                  value={key}
                  checked={topic === key}
                  onChange={() => setTopic(key)}
                  className="size-4 accent-[rgb(var(--brand))]"
                />
                {SUPPORT_TOPICS[key]}
              </label>
            ))}
          </Stagger>
          {error("topic") && (
            <p id="topic-error" className="text-sm text-danger-fg">
              {error("topic")}
            </p>
          )}
        </fieldset>
        <Field
          id="support-message"
          label="Your message"
          hint="What were you trying to do, and what happened?"
          error={error("message")}
        >
          {(a11y) => <Textarea {...a11y} rows={6} value={message} onChange={(e) => setMessage(e.target.value)} />}
        </Field>
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            <Paperclip className="size-4 text-fg-subtle" aria-hidden />A screenshot{" "}
            <span className="font-normal text-fg-subtle">(if it helps)</span>
          </p>
          <FileDrop
            files={files}
            onChange={(f) => setFiles(f.slice(-1))}
            label="Add a screenshot"
            hint="A picture, up to 5 MB"
            accept="image/*"
            maxSizeMB={5}
            multiple={false}
          />
          {error("screenshot") && <p className="text-sm text-danger-fg">{error("screenshot")}</p>}
        </div>
        <p className="text-xs text-fg-subtle">
          We&apos;ll see who you are, your business, its plan{from ? " and the page you were on" : ""}, so you
          don&apos;t have to explain.
        </p>
        <Button type="submit" fullWidth loading={busy}>
          <Send className="size-4" aria-hidden />
          Send message
        </Button>
      </form>
    </div>
  );
}
