"use client";

import * as React from "react";
import { CornerDownLeft, LoaderCircle, Search } from "lucide-react";

import { cn } from "@/lib/utils";

export type Command = {
  id: string;
  /** The heading it's listed under ("Go to", "Actions", "Businesses"…). */
  group: string;
  label: string;
  /** A quiet note on the right: a shortcut, an email, a plan. */
  hint?: string;
  icon: React.ReactNode;
  /** Other words it's found by. */
  keywords?: string;
  run: () => void;
};

/** How long typing has to pause before the server is asked (ms). */
export const SEARCH_PAUSE_MS = 200;

/**
 * The palette's frame, shared by the business app and the admin console: a native <dialog> (focus
 * trapped, Escape closes it), a search box, results in groups, arrows to move and Enter to go.
 * `commands` are filtered here as people type; `search`, when given, asks the server for more
 * (records: businesses, staff) once typing pauses, and those are listed after, as found.
 */
export function CommandMenu({
  open,
  onClose,
  commands,
  search,
  placeholder = "Search pages and actions…",
  footer,
}: {
  open: boolean;
  onClose: () => void;
  commands: Command[];
  search?: (query: string, signal: AbortSignal) => Promise<Command[]>;
  placeholder?: string;
  footer?: React.ReactNode;
}) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  // Each opening starts afresh (a new search, the first result selected), decided in the same
  // render that opens it, so the first key typed after ⌘K lands in the new search box.
  const [session, setSession] = React.useState(0);
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSession((n) => n + 1);
  }

  React.useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      d.querySelector("input")?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-label="Search or jump to"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="!m-0 !mx-auto !mt-[12vh] w-[min(40rem,calc(100vw-1.5rem))] max-w-none overflow-visible bg-transparent p-0 text-fg backdrop:bg-charcoal/50 backdrop:backdrop-blur-sm"
    >
      {open && <MenuBody key={session} commands={commands} search={search} placeholder={placeholder} footer={footer} />}
    </dialog>
  );
}

/** The local commands a query keeps: every word somewhere; those whose name has every word first. */
export function matchCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands
    .filter((c) => {
      const text = `${c.label} ${c.group} ${c.keywords ?? ""}`.toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .map((c, i) => ({ c, i, named: words.every((w) => c.label.toLowerCase().includes(w)) }))
    .sort((a, b) => Number(b.named) - Number(a.named) || a.i - b.i)
    .map(({ c }) => c);
}

function useRemote(search: ((q: string, s: AbortSignal) => Promise<Command[]>) | undefined, query: string) {
  const [found, setFound] = React.useState<{ query: string; commands: Command[] }>({ query: "", commands: [] });
  const q = query.trim();
  React.useEffect(() => {
    if (!search || q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      search(q, controller.signal)
        .then((commands) => !controller.signal.aborted && setFound({ query: q, commands }))
        .catch(() => !controller.signal.aborted && setFound({ query: q, commands: [] }));
    }, SEARCH_PAUSE_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [search, q]);
  const asking = !!search && q.length >= 2;
  return {
    commands: asking && found.query === q ? found.commands : [],
    loading: asking && found.query !== q,
  };
}

function MenuBody({
  commands,
  search,
  placeholder,
  footer,
}: {
  commands: Command[];
  search?: (query: string, signal: AbortSignal) => Promise<Command[]>;
  placeholder: string;
  footer?: React.ReactNode;
}) {
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const list = React.useRef<HTMLUListElement>(null);
  const remote = useRemote(search, query);
  const results = [...matchCommands(commands, query), ...remote.commands];
  const groups = Array.from(new Set(results.map((r) => r.group)));
  const ordered = groups.flatMap((g) => results.filter((r) => r.group === g));
  const current = ordered[Math.min(active, ordered.length - 1)];

  React.useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = ordered.length;
      if (n) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    }
    if (e.key === "Enter" && current) {
      e.preventDefault();
      current.run();
    }
  };

  return (
    <div
      className="animate-pop-in overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-pop"
      onKeyDown={onKeyDown}
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        {remote.loading ? (
          <LoaderCircle className="size-[18px] shrink-0 animate-spin text-fg-subtle" aria-hidden />
        ) : (
          <Search className="size-[18px] shrink-0 text-fg-subtle" aria-hidden />
        )}
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          placeholder={placeholder}
          role="combobox"
          aria-expanded
          aria-controls="palette-results"
          aria-activedescendant={current ? `cmd-${current.id}` : undefined}
          aria-label={placeholder.replace(/…$/, "")}
          autoComplete="off"
          spellCheck={false}
          className="h-14 min-w-0 flex-1 bg-transparent text-[16px] text-fg outline-none placeholder:text-fg-subtle"
        />
        <kbd className="rounded-md border border-line bg-surface-subtle px-1.5 py-0.5 text-[11px] font-semibold text-fg-subtle">
          esc
        </kbd>
      </div>

      <ul
        ref={list}
        id="palette-results"
        role="listbox"
        aria-label="Results"
        aria-busy={remote.loading}
        className="max-h-[min(24rem,55vh)] overflow-y-auto p-2"
      >
        {!ordered.length && (
          <li className="px-3 py-10 text-center text-sm text-fg-muted">
            {remote.loading ? "Searching…" : <>Nothing matches &ldquo;{query}&rdquo;.</>}
          </li>
        )}
        {groups.map((group) => (
          <li key={group} role="presentation">
            <p className="px-3 pb-1.5 pt-3 text-[11px] font-bold uppercase tracking-[0.12em] text-fg-subtle first:pt-1">
              {group}
            </p>
            <ul role="presentation">
              {results
                .filter((r) => r.group === group)
                .map((command) => {
                  const selected = command === current;
                  return (
                    <li
                      key={command.id}
                      id={`cmd-${command.id}`}
                      role="option"
                      aria-selected={selected}
                      onMouseMove={() => setActive(ordered.indexOf(command))}
                      onClick={command.run}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
                        selected ? "bg-brand-subtle text-fg" : "text-fg",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-4",
                          selected ? "bg-surface text-brand-fg shadow-button" : "bg-surface-subtle text-fg-muted",
                        )}
                        aria-hidden
                      >
                        {command.icon}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-semibold">{command.label}</span>
                      {command.hint && (
                        <span className="min-w-0 max-w-[45%] shrink truncate text-xs text-fg-subtle">
                          {command.hint}
                        </span>
                      )}
                      {selected && <CornerDownLeft className="size-4 shrink-0 text-brand-fg" aria-hidden />}
                    </li>
                  );
                })}
            </ul>
          </li>
        ))}
      </ul>

      <div className="flex items-center gap-4 border-t border-line bg-surface-subtle/60 px-4 py-2.5 text-xs text-fg-subtle">
        <span>
          <MenuKey>↑</MenuKey> <MenuKey>↓</MenuKey> to move
        </span>
        <span>
          <MenuKey>↵</MenuKey> to open
        </span>
        <span className="ml-auto hidden sm:inline">
          {footer ?? (
            <>
              <MenuKey>G</MenuKey> then a letter jumps to a page
            </>
          )}
        </span>
      </div>
    </div>
  );
}

export function MenuKey({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded border border-line bg-surface px-1 font-sans text-[10px] font-bold text-fg-muted">
      {children}
    </kbd>
  );
}
