import * as React from "react";
import Link from "next/link";

import { type Block, type Inline, parseMarkdown } from "@/lib/help/markdown";

/**
 * Markdown for the site's long pages (the terms, the privacy policy), drawn with React from the help
 * centre's parsed tree: never HTML, so nothing but words and safe links reach the page. Plain
 * elements, styled by the site's `.s-prose`.
 */
export function Prose({ source }: { source: string }) {
  return <div className="s-prose">{parseMarkdown(source).map(block)}</div>;
}

function block(b: Block, i: number) {
  switch (b.t) {
    case "h":
      return b.level === 2 ? <h2 key={i}>{inline(b.c)}</h2> : <h3 key={i}>{inline(b.c)}</h3>;
    case "p":
      return <p key={i}>{inline(b.c)}</p>;
    case "ol":
      return (
        <ol key={i} start={b.start}>
          {b.items.map((item, n) => (
            <li key={n}>{inline(item)}</li>
          ))}
        </ol>
      );
    case "ul":
      return (
        <ul key={i}>
          {b.items.map((item, n) => (
            <li key={n}>{inline(item)}</li>
          ))}
        </ul>
      );
    case "tip":
      return (
        <blockquote key={i}>
          {b.c.map((line, n) => (
            <p key={n}>{inline(line)}</p>
          ))}
        </blockquote>
      );
    case "img":
      return null;
  }
}

function inline(nodes: Inline[]): React.ReactNode {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return n.v;
      case "strong":
        return <strong key={i}>{inline(n.c)}</strong>;
      case "em":
        return <em key={i}>{inline(n.c)}</em>;
      case "code":
        return <code key={i}>{n.v}</code>;
      case "link":
        return n.href.startsWith("/") ? (
          <Link key={i} href={n.href}>
            {inline(n.c)}
          </Link>
        ) : (
          <a key={i} href={n.href} rel="noopener noreferrer">
            {inline(n.c)}
          </a>
        );
    }
  });
}
