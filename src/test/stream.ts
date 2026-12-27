import type * as React from "react";
import { renderToReadableStream } from "react-dom/server";

/**
 * Renders a page (Server Components and all) the way it streams to the browser, and gives back each
 * piece in the order it was sent: what shows first, and what fills in after. `when(text)` is the
 * piece a text first arrived in, so a test can say "the header came before the slow part".
 */
export async function streamPage(page: React.ReactNode) {
  const errors: unknown[] = [];
  const stream = await renderToReadableStream(page, { onError: (e) => void errors.push(e) });
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const pieces: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pieces.push(decoder.decode(value));
  }
  const when = (text: string) => pieces.findIndex((piece) => piece.includes(text));
  return { pieces, errors, when, html: pieces.join("") };
}

/** A loader that answers after `ms`: a slow part, on purpose. */
export const slowly = <T>(value: T, ms = 40) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
