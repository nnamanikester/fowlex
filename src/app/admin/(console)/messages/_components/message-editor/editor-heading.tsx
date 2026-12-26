"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Copy, Trash2 } from "lucide-react";

import { STATE } from "../words";
import { done } from "@/components/kit/notify";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { asProblem, authRequest } from "@/lib/auth/client";
import type { MessageDetail } from "@/lib/messages/service";

import { type Draft, type Problem } from "./helpers";

/** The editor's heading: back to Messages, the title and where it stands, and what can be done with it. */
export function EditorHeading({
  loaded,
  draft,
  state,
  published,
  ended,
  busy,
  setBusy,
  setProblem,
  setRemoving,
  setEnding,
  save,
}: {
  loaded: MessageDetail | null;
  draft: Draft;
  state: string;
  published: boolean;
  ended: boolean;
  busy: string | null;
  setBusy: (busy: string | null) => void;
  setProblem: (problem: Problem | null) => void;
  setRemoving: (removing: boolean) => void;
  setEnding: (ending: boolean) => void;
  save: (publish: boolean) => Promise<void>;
}) {
  const router = useRouter();
  return (
    <div className="space-y-3">
      <Link
        href="/messages"
        className="focus-ring inline-flex items-center gap-1 rounded-md text-sm font-semibold text-brand-fg"
      >
        <ChevronLeft className="size-4" aria-hidden /> Messages
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-fg-heading [overflow-wrap:anywhere]">
            {loaded?.title || (draft.kind === "news" ? "New What's new" : "New notice")}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
            <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>
            {loaded && <span>{loaded.audience.words}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {loaded && (
            <Button
              variant="ghost"
              loading={busy === "copy"}
              onClick={async () => {
                setBusy("copy");
                try {
                  const r = await authRequest<{ message: MessageDetail }>(
                    `/api/announcements/${loaded.id}/duplicate`,
                    "POST",
                  );
                  done("Copied as a new draft");
                  router.push(`/messages/${r.message.id}`);
                } catch (e) {
                  setProblem(asProblem(e));
                } finally {
                  setBusy(null);
                }
              }}
            >
              <Copy aria-hidden /> Duplicate
            </Button>
          )}
          {loaded && !published && (
            <Button variant="ghost" onClick={() => setRemoving(true)}>
              <Trash2 aria-hidden /> Delete draft
            </Button>
          )}
          {(state === "live" || state === "scheduled") && (
            <Button variant="danger" onClick={() => setEnding(true)}>
              Take it down
            </Button>
          )}
          {!ended && (
            <Button variant="secondary" loading={busy === "save"} onClick={() => void save(false)}>
              {published ? "Save changes" : "Save draft"}
            </Button>
          )}
          {!published && (
            <Button loading={busy === "publish"} onClick={() => void save(true)}>
              {draft.startsLater ? "Schedule" : "Publish now"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
