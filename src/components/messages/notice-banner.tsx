"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Megaphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-classes";
import { isInApp, type MessageContent } from "@/lib/messages/content";
import { cn } from "@/lib/utils";

/**
 * A notice from Fowlex (7.11): a calm banner at the top of the page, never a pop-up, with an
 * optional picture beside the words (above them on a phone), an optional link, and "Got it" to put
 * it away. The console's preview shows this same banner.
 */
export function NoticeBanner({
  message,
  onDismiss,
  onLink,
  className,
}: {
  message: Pick<MessageContent, "title" | "body" | "image" | "link">;
  onDismiss?: () => void;
  onLink?: () => void;
  className?: string;
}) {
  const link = message.link;
  return (
    <article
      aria-label={message.title}
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-brand-line bg-brand-subtle p-4 sm:flex-row sm:items-start",
        className,
      )}
    >
      {message.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- Fowlex's own uploaded pictures, any size
        <img
          src={message.image.url}
          alt={message.image.alt || ""}
          className="aspect-[16/9] w-full rounded-lg border border-line object-cover sm:aspect-square sm:w-24 sm:shrink-0"
        />
      ) : (
        <Megaphone className="mt-0.5 hidden size-4 shrink-0 text-brand-fg sm:block" aria-hidden />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-fg">From Fowlex</p>
        <h2 className="font-semibold text-fg-heading">{message.title}</h2>
        <div className="space-y-2 text-sm text-fg">
          {message.body
            .split(/\n{2,}/)
            .filter(Boolean)
            .map((p, i) => (
              <p key={i} className="whitespace-pre-line">
                {p}
              </p>
            ))}
        </div>
        {link && (
          <Link
            href={link.href}
            onClick={onLink}
            {...(!isInApp(link.href) && { target: "_blank", rel: "noreferrer" })}
            className={cn(buttonClasses({ variant: "link", size: "sm" }), "mt-1 inline-flex items-center gap-1")}
          >
            {link.label} <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      <Button variant="ghost" size="sm" onClick={onDismiss} className="self-end sm:self-start">
        Got it
      </Button>
    </article>
  );
}
