"use client";

import * as React from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest, asProblem } from "@/lib/auth/client";
import type { Outgoing, Stuck } from "@/lib/offline/outbox";
import type { Paged } from "@/lib/paging";

/** Where the one already there is looked for, by kind: the list that has it, for the farm it was added on. */
const NOUN: Record<NonNullable<Stuck["adds"]>["kind"], string> = {
  customer: "customer",
  supplier: "supplier",
  item: "item",
  house: "house",
  person: "person",
};
const LOOK_IN: Record<NonNullable<Stuck["adds"]>["kind"], (name: string) => string> = {
  customer: (name) => `/api/customers?q=${encodeURIComponent(name)}&status=active`,
  supplier: (name) => `/api/suppliers?q=${encodeURIComponent(name)}`,
  item: () => "/api/inventory/items",
  house: () => "/api/houses",
  person: () => "/api/employees?size=200",
};

/** "The contract for Mama Ngozi is waiting.", "The contract for Mama Ngozi and Order for … are waiting." */
export function waitingWords(waiting: Outgoing[]) {
  if (!waiting.length) return "";
  const names = waiting.map((w) => w.label);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return `${list} ${names.length === 1 ? "is" : "are"} waiting.`;
}

type Kind = NonNullable<Stuck["adds"]>["kind"];

/**
 * Why an add was refused, in a few words that follow a colon (lower-first, no instruction: the
 * buttons are the instruction), from the refusal's code, never the server's own sentence.
 */
export function refusalReason(kind: Kind, name: string, code?: string) {
  const one = `${/^[aeiou]/.test(NOUN[kind]) ? "an" : "a"} ${NOUN[kind]}`;
  switch (code) {
    case "duplicate":
    case "duplicate_name":
      return `there's already ${one} called ${name}`;
    case "id_taken":
    case "invalid_id":
      return "the id this phone gave it can't be used";
    case "limit_reached":
      return `the plan has no room for another ${NOUN[kind]}`;
    case "forbidden":
      return `your role can't add ${one}`;
    case "read_only":
      return "the business can only look for now, not add";
    case "feature_locked":
    case "feature_paused":
      return `adding ${one} isn't open on the plan now`;
    default:
      return "something in it needs changing";
  }
}

/** "Mama Ngozi wasn't saved: there's already a customer called Mama Ngozi. The contract for Mama Ngozi is waiting." */
export function stuckWords(stuck: Stuck, waiting: Outgoing[]) {
  const why = stuck.adds
    ? `${stuck.adds.name} wasn't saved: ${refusalReason(stuck.adds.kind, stuck.adds.name, stuck.code)}.`
    : `${stuck.label} wasn't saved: ${stuck.message}`;
  return [why, waitingWords(waiting)].filter(Boolean).join(" ");
}

/**
 * A customer or supplier added with no signal that the server refused (a name already taken, say),
 * with what's waiting for it. It's put right here: send it again under another name, or use the one
 * already on Fowlex; either way what waits for it then goes (docs/flows.md, "Added offline, used offline").
 */
export function StuckAdd({
  stuck,
  waiting,
  onRetry,
  onUseInstead,
  onDismiss,
}: {
  stuck: Stuck;
  waiting: Outgoing[];
  onRetry: (body: Record<string, unknown>) => void;
  onUseInstead: (id: string) => void;
  onDismiss: () => void;
}) {
  const kind = stuck.adds!.kind;
  const [naming, setNaming] = React.useState(false);
  const [name, setName] = React.useState(stuck.adds!.name);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  /** The one of that name already on Fowlex, used by what was waiting. */
  const takeExisting = async () => {
    setBusy(true);
    setProblem(null);
    try {
      type Named = { id: string; name: string };
      const found = await apiRequest<Paged<Named> | Named[]>(LOOK_IN[kind](stuck.adds!.name), "GET", undefined, {
        farm: stuck.farm ?? null,
      });
      const rows = Array.isArray(found) ? found : found.rows;
      const same = rows.find((r) => r.name.trim().toLowerCase() === stuck.adds!.name.trim().toLowerCase());
      if (same) onUseInstead(same.id);
      else setProblem(`There's no ${NOUN[kind]} called ${stuck.adds!.name} now. Change the name instead.`);
    } catch (e) {
      setProblem(asProblem(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="space-y-2 rounded-lg bg-danger-subtle px-2.5 py-2">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-fg">{stuckWords(stuck, waiting)}</p>
        {!waiting.length && (
          <button
            type="button"
            aria-label={`Dismiss ${stuck.label}`}
            onClick={onDismiss}
            className="focus-ring grid size-7 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-surface"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
      {problem && <p className="text-danger-fg">{problem}</p>}
      {naming ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onRetry({ ...stuck.body, name: name.trim() });
          }}
        >
          <label className="sr-only" htmlFor={`rename-${stuck.requestId}`}>
            The {NOUN[kind]}&apos;s name
          </label>
          <Input
            id={`rename-${stuck.requestId}`}
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            className="h-9 min-w-0 flex-1"
          />
          <Button size="sm" type="submit" disabled={!name.trim()}>
            Send
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" changes={false} onClick={() => setNaming(true)}>
            Change the name
          </Button>
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void takeExisting()}>
            Use the {NOUN[kind]} already there
          </Button>
        </div>
      )}
    </li>
  );
}
