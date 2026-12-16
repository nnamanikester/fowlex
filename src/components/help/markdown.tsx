import * as React from "react";
import Link from "next/link";
import { Lightbulb } from "lucide-react";

import { type Block, type Inline, parseMarkdown } from "@/lib/help/markdown";
import { cn } from "@/lib/utils";

/**
 * A guide's Markdown, drawn with React from the parsed tree (src/lib/help/markdown.ts): nothing
 * is ever set as HTML, so a guide can't put a script or a stray tag on the page. Steps are big
 * numbered circles a thumb can follow; pictures load lazily, sized for a phone; the tip is a calm
 * blue box.
 */
export function GuideBody({ source, className }: { source: string; className?: string }) {
  return (
    <div className={cn("space-y-4 text-[15px] leading-7 text-fg", className)}>{parseMarkdown(source).map(block)}</div>
  );
}

function block(b: Block, i: number) {
  switch (b.t) {
    case "h":
      return b.level === 2 ? (
        <h2 key={i} className="pt-2 text-lg font-bold text-fg-heading">
          {inline(b.c)}
        </h2>
      ) : (
        <h3 key={i} className="pt-1 text-base font-bold text-fg-heading">
          {inline(b.c)}
        </h3>
      );
    case "p":
      return <p key={i}>{inline(b.c)}</p>;
    case "ol":
      return (
        <ol key={i} start={b.start} className="space-y-3">
          {b.items.map((item, n) => (
            <li key={n} className="flex gap-3">
              <span
                aria-hidden
                className="num mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand-subtle text-sm font-bold text-brand-fg"
              >
                {b.start + n}
              </span>
              <span className="min-w-0 flex-1">{inline(item)}</span>
            </li>
          ))}
        </ol>
      );
    case "ul":
      return (
        <ul key={i} className="space-y-2">
          {b.items.map((item, n) => (
            <li key={n} className="flex gap-3">
              <span aria-hidden className="mt-[11px] size-1.5 shrink-0 rounded-full bg-brand" />
              <span className="min-w-0 flex-1">{inline(item)}</span>
            </li>
          ))}
        </ul>
      );
    case "tip":
      return (
        <aside
          key={i}
          aria-label="Tip"
          className="flex gap-3 rounded-xl border border-info-line bg-info-subtle px-4 py-3 text-info-fg [&_strong]:text-current"
        >
          <Lightbulb className="mt-1 size-4 shrink-0" aria-hidden />
          <div className="min-w-0 space-y-2">
            {b.c.map((p, n) => (
              <p key={n}>{inline(p)}</p>
            ))}
          </div>
        </aside>
      );
    case "img":
      return (
        <figure key={i} className="flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- a guide's picture: any size, from the guide */}
          <img
            src={b.src}
            alt={b.alt}
            loading="lazy"
            decoding="async"
            className="h-auto max-h-[34rem] w-auto max-w-full rounded-xl border border-line bg-surface-subtle shadow-card"
          />
        </figure>
      );
  }
}

function inline(nodes: Inline[]): React.ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return <React.Fragment key={i}>{n.v}</React.Fragment>;
      case "strong":
        return (
          <strong key={i} className="font-bold text-fg-heading">
            {inline(n.c)}
          </strong>
        );
      case "em":
        return <em key={i}>{inline(n.c)}</em>;
      case "code":
        return (
          <code key={i} className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-[0.9em]">
            {n.v}
          </code>
        );
      case "link":
        return n.href.startsWith("/") ? (
          <Link
            key={i}
            href={n.href}
            className="focus-ring rounded font-semibold text-brand-fg underline-offset-4 hover:underline"
          >
            {inline(n.c)}
          </Link>
        ) : (
          <a
            key={i}
            href={n.href}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring rounded font-semibold text-brand-fg underline-offset-4 hover:underline"
          >
            {inline(n.c)}
          </a>
        );
    }
  });
}
