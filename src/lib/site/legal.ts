import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/legal";

export type LegalDoc = "terms" | "privacy";

const VERSIONS: Record<LegalDoc, string> = { terms: TERMS_VERSION, privacy: PRIVACY_VERSION };

/**
 * A legal document as the site shows it, from `docs/legal/<doc>.md` (read when the page is built).
 * Its first line names its version ("Version: 2026-12-15"), which must be the one sign-up records
 * (`TERMS_VERSION`/`PRIVACY_VERSION`): a mismatch fails here rather than showing terms people
 * didn't agree to. Cached: it only changes with a release.
 */
export async function legalDoc(doc: LegalDoc): Promise<{ version: string; body: string }> {
  "use cache";
  const source = await readFile(path.join(process.cwd(), "docs", "legal", `${doc}.md`), "utf8");
  const [first, ...rest] = source.split("\n");
  const version = /^Version: (\d{4}-\d{2}-\d{2})$/.exec(first.trim())?.[1];
  if (version !== VERSIONS[doc])
    throw new Error(`docs/legal/${doc}.md is version ${version ?? "unknown"}, but sign-up records ${VERSIONS[doc]}.`);
  return { version, body: rest.join("\n").trim() };
}

/** "2026-12-15" as people read it: "15 December 2026". */
export const versionDate = (version: string) =>
  new Date(`${version}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
