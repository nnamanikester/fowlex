import * as React from "react";

import { PartError } from "./part-error";

/**
 * One part of a page (a card, a list, a chart) that brings its own data: it awaits its own loader
 * inside, shows `fallback` (a skeleton the part's shape) until it's ready, and if it fails, says so
 * calmly in its own place while the rest of the page carries on. The page only lays parts out and
 * passes them ids and the period, never data. See docs/parts.md.
 */
export function Part({
  fallback,
  label,
  className,
  children,
}: {
  /** The part's shape while it loads (StatCardSkeleton, ListCardSkeleton, TableSkeleton, …). */
  fallback: React.ReactNode;
  /** What the part is, said in its note if it doesn't load ("The money board"). */
  label?: string;
  /** Sizes the note to sit where the part would. */
  className?: string;
  children: React.ReactNode;
}) {
  const held = label ? heldOnPurpose(label) : null;
  return (
    <PartError label={label} className={className}>
      <React.Suspense fallback={fallback}>{held ? <Held {...held}>{children}</Held> : children}</React.Suspense>
    </PartError>
  );
}

const named = (list: string | undefined, label: string) =>
  !!list &&
  list
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .includes(label.toLowerCase());

/**
 * Seeing a page's skeletons and notes in a browser while building it (never in production): parts
 * named in FOWLEX_SLOW_PARTS ("Low stock,The money board") arrive FOWLEX_SLOW_MS late (4 s), and
 * those in FOWLEX_FAIL_PARTS fail after it.
 */
function heldOnPurpose(label: string) {
  if (process.env.NODE_ENV === "production") return null;
  const slow = named(process.env.FOWLEX_SLOW_PARTS, label);
  const fail = named(process.env.FOWLEX_FAIL_PARTS, label);
  if (!slow && !fail) return null;
  return { ms: Number(process.env.FOWLEX_SLOW_MS) || 4000, fail, label };
}

async function Held({
  ms,
  fail,
  label,
  children,
}: {
  ms: number;
  fail: boolean;
  label: string;
  children: React.ReactNode;
}) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  if (fail) throw new Error(`${label} failed on purpose (FOWLEX_FAIL_PARTS)`);
  return <>{children}</>;
}
