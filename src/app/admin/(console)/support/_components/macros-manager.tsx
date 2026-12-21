"use client";

import * as React from "react";
import { MessageSquareText, Pencil, Plus, Trash2 } from "lucide-react";

import type { Macro } from "./ticket-view";
import { Field, FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress, useLoaded, useSearchBox } from "@/components/tables/use-paged";
import { asProblem, authRequest } from "@/lib/auth/client";
import type { Paged } from "@/lib/paging";
import { cn } from "@/lib/utils";

const SIZE = 25;
type Saved = Macro & { updatedByName?: string; updatedAt?: string };

/**
 * The team's saved replies: each a title to find it by and the words, with blanks filled in when
 * it's used in a reply. The most used first. Adding, changing and removing are audited.
 */
export function MacrosManager({ onChanged }: { onChanged: () => void }) {
  const { params, go } = useAddress();
  const page = pageIn(params, "repliesPage");
  const q = params.get("repliesQ") ?? "";
  const url = `/api/support/macros?${new URLSearchParams({ page: String(page), size: String(SIZE), ...(q && { q }) })}`;
  const { data, stale, failure, reload } = useLoaded<Paged<Saved>>(url);
  const [search, setSearch] = useSearchBox(q, (next) => go({ repliesQ: next, repliesPage: undefined }));
  const [editing, setEditing] = React.useState<Saved | "new" | null>(null);
  const [removing, setRemoving] = React.useState<Saved | null>(null);
  const changed = () => {
    void reload();
    onChanged();
  };
  const macros = data?.rows ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-fg-muted">
          Answers the team gives often. In a reply, choose Saved replies: <code>{"{{name}}"}</code> becomes the
          person&rsquo;s first name, <code>{"{{business}}"}</code> their business, <code>{"{{number}}"}</code> the
          message&rsquo;s number and <code>{"{{agent}}"}</code> your name.
        </p>
        <Button onClick={() => setEditing("new")}>
          <Plus aria-hidden /> Add a saved reply
        </Button>
      </div>
      <label className="relative block max-w-xs">
        <span className="sr-only">Search saved replies</span>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by title"
          className="focus-ring h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm"
        />
      </label>
      {failure && <FormAlert title={failure.message} />}
      {!data ? (
        !failure && <p className="text-sm text-fg-muted">Loading the saved replies…</p>
      ) : macros.length ? (
        <ul
          aria-label="Saved replies"
          aria-busy={stale}
          className={cn(
            "divide-y divide-line rounded-2xl border border-line bg-surface shadow-card",
            stale && "opacity-60 transition-opacity",
          )}
        >
          {macros.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-fg-heading">{m.title}</p>
                <p className="line-clamp-2 whitespace-pre-line text-sm text-fg-muted">{m.body}</p>
                <p className="mt-1 text-xs text-fg-subtle">
                  Used {m.uses === 1 ? "once" : `${m.uses} times`}
                  {m.updatedByName ? ` · last changed by ${m.updatedByName}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(m)} aria-label={`Change ${m.title}`}>
                  <Pencil aria-hidden /> Change
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRemoving(m)} aria-label={`Remove ${m.title}`}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : q ? (
        <p className="text-sm text-fg-muted">No saved reply has &ldquo;{q}&rdquo; in its title.</p>
      ) : (
        <EmptyState
          icon={<MessageSquareText />}
          title="No saved replies yet"
          description="Save an answer the team writes often, and use it in any reply in two clicks."
        />
      )}
      {data && (
        <ServerPager page={data.page} size={data.size} total={data.total} onPage={(p) => go({ repliesPage: p })} />
      )}

      {editing && (
        <Editor
          macro={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            changed();
          }}
        />
      )}
      {removing && (
        <ConfirmSheet
          open
          onClose={() => setRemoving(null)}
          destructive
          reason={false}
          title={`Remove "${removing.title}"`}
          consequences={["It's gone from everyone's Saved replies.", "Replies already sent with it stay as they were."]}
          confirmLabel="Remove it"
          onConfirm={async () => {
            await authRequest(`/api/support/macros/${removing.id}`, "DELETE");
            done("Saved reply removed");
            setRemoving(null);
            changed();
          }}
        />
      )}
    </div>
  );
}

function Editor({ macro, onClose, onSaved }: { macro: Saved | null; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = React.useState(macro?.title ?? "");
  const [body, setBody] = React.useState(macro?.body ?? "");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  return (
    <Sheet
      open
      onClose={onClose}
      title={macro ? "Change the saved reply" : "Add a saved reply"}
      footer={
        <div className="flex w-full justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setProblem(null);
              try {
                await authRequest(
                  macro ? `/api/support/macros/${macro.id}` : "/api/support/macros",
                  macro ? "PATCH" : "POST",
                  {
                    title,
                    body,
                  },
                );
                done(macro ? "Saved reply changed" : "Saved reply added");
                onSaved();
              } catch (e) {
                setProblem(asProblem(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field
          id="macro-title"
          label="Title"
          hint="How the team finds it."
          error={problem?.field === "title" ? problem.message : null}
        >
          {(a11y) => <Input {...a11y} value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <Field
          id="macro-body"
          label="The reply"
          hint="{{name}}, {{business}}, {{number}} and {{agent}} are filled in when it's used."
          error={problem?.field === "body" ? problem.message : null}
        >
          {(a11y) => <Textarea {...a11y} rows={8} value={body} onChange={(e) => setBody(e.target.value)} />}
        </Field>
        {problem && !problem.field && <FormAlert title={problem.message} />}
      </div>
    </Sheet>
  );
}
