"use client";

import * as React from "react";
import Link from "next/link";
import { NotebookPen } from "lucide-react";

import { useConsole } from "../../../../_components/console-context";
import { FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import type { BusinessProfile } from "@/lib/admin/business-profile";
import { asProblem, authRequest } from "@/lib/auth/client";

import { day } from "./helpers";

export function SupportTab({
  profile,
  base,
  onNote,
}: {
  profile: BusinessProfile;
  base: string;
  onNote: () => Promise<void>;
}) {
  const { can, why } = useConsole();
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await authRequest(`${base}/notes`, "POST", { text });
      setText("");
      await onNote();
      done("Note added");
    } catch (e) {
      setProblem(asProblem(e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Panel label="Support messages" title="Support messages" description="What it wrote to Fowlex." flush>
        {profile.support.length ? (
          <ul className="divide-y divide-line">
            {profile.support.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/support/${s.id}`}
                  className="focus-ring flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-surface-subtle"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-fg">{s.topic}</span>
                    <span className="block truncate text-xs text-fg-subtle">
                      {s.number} · {s.from} · {day(s.lastMessageAt)}
                    </span>
                  </span>
                  <Badge tone={s.status === "resolved" ? "neutral" : "info"}>{s.status.replace("_", " ")}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<NotebookPen />}
            title="No messages"
            description="Messages from the app's Help land here."
          />
        )}
      </Panel>
      <Panel
        label="Private notes"
        title="Private notes"
        description="Only Fowlex's staff see these. Each is kept, with who wrote it."
      >
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label htmlFor="note" className="sr-only">
            A private note
          </label>
          <Textarea
            id="note"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="What happened, what was agreed, what to watch"
          />
          {problem && <FormAlert title={problem} />}
          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              loading={busy}
              disabled={!text.trim() || !can("notes.write")}
              reason={why("notes.write") ?? "Write the note first."}
            >
              Add note
            </Button>
          </div>
        </form>
        {profile.notes.length > 0 && (
          <ul className="mt-4 space-y-3">
            {profile.notes.map((n) => (
              <li key={n.id} className="rounded-lg bg-surface-subtle p-3 text-sm">
                <p className="whitespace-pre-wrap text-fg">{n.text}</p>
                <p className="mt-1 text-xs text-fg-subtle">
                  {n.byName} · {day(n.at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
