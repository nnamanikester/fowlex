"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, ImageIcon } from "lucide-react";

import { STATUS, when } from "../words";
import { LookAsButton } from "../../../businesses/_components/visit-section";
import { Badge } from "@/components/ui/badge";

import { type Ticket } from "./types";

/**
 * The business beside the message, as a band under its header: who wrote and their business (plan,
 * subscription, look as it), where they were, and their other messages, folded away until wanted.
 */
export function Context({ t }: { t: Ticket }) {
  const c = t.context;
  const [more, setMore] = React.useState(false);
  return (
    <section
      aria-label="About the business"
      className="border-b border-line bg-surface-subtle/60 px-4 py-2.5 text-sm md:px-5"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0">
          <span className="font-semibold text-fg-heading">{t.name}</span>
          <span className="text-fg-muted"> · {t.role} · </span>
          <Link href={`/businesses/${t.businessId}`} className="font-semibold text-brand-fg hover:underline">
            {t.businessName || c.business?.name || "the business"}
            <ExternalLink className="ml-0.5 inline size-3" aria-hidden />
          </Link>
        </p>
        <p className="text-fg-muted">
          {t.plan || "No plan"}
          {c.subscription && ` · ${c.subscription.status.replace("_", " ")}, ${c.subscription.interval}`}
        </p>
        <div className="ml-auto flex items-center gap-2">
          {c.business && (
            <LookAsButton
              base={`/api/businesses/${c.business.id}`}
              businessName={c.business.name}
              ownerName={c.owner?.name ?? null}
              onStarted={() => undefined}
            />
          )}
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((m) => !m)}
            className="focus-ring rounded-md px-2 py-1 text-xs font-semibold text-brand-fg hover:bg-brand-subtle"
          >
            {more ? "Less" : "More"}
          </button>
        </div>
      </div>
      {more && (
        <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-fg-subtle">Email</dt>
            <dd className="break-all text-fg">{t.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-subtle">Where they were</dt>
            <dd className="font-mono text-xs text-fg">{t.page || "Not known"}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-subtle">App and browser</dt>
            <dd className="text-xs text-fg">
              {t.appVersion || "?"} · {t.userAgent.split(")")[0].replace("Mozilla/5.0 (", "") || "not known"}
            </dd>
          </div>
          {c.business?.joinedAt && (
            <div>
              <dt className="text-xs text-fg-subtle">Joined</dt>
              <dd className="text-fg">{when(c.business.joinedAt).split(",")[0]}</dd>
            </div>
          )}
          {t.screenshot && (
            <div>
              <dt className="text-xs text-fg-subtle">Screenshot</dt>
              <dd>
                <a
                  href={t.screenshot.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-brand-fg hover:underline"
                >
                  <ImageIcon className="size-3.5" aria-hidden /> Their screenshot
                </a>
              </dd>
            </div>
          )}
          <div className="sm:col-span-2 lg:col-span-3">
            <dt className="text-xs text-fg-subtle">Their other messages</dt>
            <dd>
              {c.others.length ? (
                <ul className="mt-1 flex flex-wrap gap-2">
                  {c.others.map((o) => (
                    <li key={o.id}>
                      <Link
                        href={`/support?queue=all&open=${o.id}`}
                        className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-2 py-1 hover:border-line-strong"
                      >
                        <span className="font-mono text-xs text-fg-subtle">{o.number}</span>
                        <span className="text-fg">{o.topic}</span>
                        <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label.split(" ")[0]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-fg-muted">None.</span>
              )}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
