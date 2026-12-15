"use client";

import * as React from "react";
import { Check, ChevronDown, Search } from "lucide-react";

import { inputClasses } from "./input";
import { cn } from "@/lib/utils";

type Choice = { value: string; label: string; disabled: boolean; group: string | null };

/** The options inside a Select's children: `<option>`s, in `<optgroup>`s or not, as written. */
function choicesOf(children: React.ReactNode, group: string | null = null): Choice[] {
  return React.Children.toArray(children).flatMap((child) => {
    if (!React.isValidElement(child)) return [];
    const props = child.props as { value?: unknown; label?: string; disabled?: boolean; children?: React.ReactNode };
    if (child.type === "optgroup") return choicesOf(props.children, props.label ?? null);
    if (child.type !== "option") return [];
    const label = React.Children.toArray(props.children).join("");
    return [
      { value: props.value === undefined ? label : String(props.value), label, disabled: !!props.disabled, group },
    ];
  });
}

/** Lower case, accents off, so "lasota" finds "LaSota" and "nd" finds "Newcastle (ND)". */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

type Props = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "onBlur"> & {
  /** Called like a native select's: `e.target.value` is the choice. */
  onChange?: (e: { target: { value: string; name?: string; id?: string } }) => void;
  onBlur?: (e: { target: { value: string; name?: string; id?: string } }) => void;
  /** What the field says while nothing is chosen; never one of the choices. */
  placeholder?: string;
};

/**
 * A dropdown you can search: tap it, type a few letters, pick. Written like a native select
 * (`<option>`s and `<optgroup>`s as children, `value`, `onChange(e)`), so every form uses it the
 * same way. Arrow keys move, Enter picks, Escape closes without closing the drawer it's in.
 */
export const Select = React.forwardRef<HTMLButtonElement, Props>(function Select(
  {
    className,
    children,
    value,
    defaultValue,
    onChange,
    onBlur,
    name,
    id,
    disabled,
    "aria-label": ariaLabel,
    "aria-labelledby": labelledBy,
    "aria-describedby": describedBy,
    "aria-invalid": invalid,
    placeholder,
  },
  ref,
) {
  const choices = React.useMemo(() => choicesOf(children), [children]);
  const [own, setOwn] = React.useState(String(defaultValue ?? choices[0]?.value ?? ""));
  const current = value === undefined ? own : String(value);
  const selected = choices.find((c) => c.value === current);

  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const [up, setUp] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const button = React.useRef<HTMLButtonElement | null>(null);
  const search = React.useRef<HTMLInputElement>(null);
  const list = React.useRef<HTMLUListElement>(null);
  const listId = React.useId();
  // A button isn't named by its <label> the way a select is: take the label's words (without the
  // field's own, when the label wraps it) as its name.
  const [labelName, setLabelName] = React.useState<string | undefined>();
  React.useEffect(() => {
    const el = button.current;
    if (!el || ariaLabel || labelledBy) return;
    const label =
      el.closest("label") ??
      (el.id ? document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(el.id)}"]`) : null);
    if (!label) return;
    const copy = label.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[data-select-root]").forEach((n) => n.remove());
    setLabelName(copy.textContent?.replace(/\s+/g, " ").trim() || undefined);
  }, [ariaLabel, labelledBy]);

  const words = fold(query).split(/\s+/).filter(Boolean);
  const shown = words.length
    ? choices.filter((c) => words.every((w) => fold(`${c.label} ${c.group ?? ""}`).includes(w)))
    : choices;
  const enabled = shown.filter((c) => !c.disabled);

  const show = () => {
    if (disabled) return;
    // Open upwards when there isn't room below (at the foot of a drawer, say).
    const rect = button.current?.getBoundingClientRect();
    setUp(!!rect && window.innerHeight - rect.bottom < 320 && rect.top > window.innerHeight - rect.bottom);
    setQuery("");
    // Start on the current choice, in the whole list (the last search is cleared).
    setActive(
      Math.max(
        0,
        choices.filter((c) => !c.disabled).findIndex((c) => c.value === current),
      ),
    );
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const pick = (c: Choice) => {
    if (c.disabled) return;
    if (value === undefined) setOwn(c.value);
    if (c.value !== current) onChange?.({ target: { value: c.value, name, id } });
    close();
  };

  React.useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) {
        setOpen(false);
        onBlur?.({ target: { value: current, name, id } });
      }
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, current, name, id, onBlur]);

  // Keep the highlighted choice in view.
  React.useEffect(() => {
    if (open) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (enabled.length ? (a + step + enabled.length) % enabled.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (enabled[active]) pick(enabled[active]);
    } else if (e.key === "Escape") {
      // Closes the list, not the drawer around it.
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  let lastGroup: string | null = null;
  return (
    <div ref={root} data-select-root className="relative">
      <button
        ref={(el) => {
          button.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        type="button"
        id={id}
        name={name}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel ?? labelName}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        disabled={disabled}
        data-value={current}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          // Open, the keys work the list (before focus has moved into the search, too).
          if (open) onKey(e);
          else if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            show();
          } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
            // Typing on the closed field starts a search (with that letter, once).
            e.preventDefault();
            show();
            setQuery(e.key);
            setActive(0);
          }
        }}
        onBlur={(e) => {
          if (!open && !root.current?.contains(e.relatedTarget as Node))
            onBlur?.({ target: { value: current, name, id } });
        }}
        className={cn(
          inputClasses,
          // A button counts as read-only to CSS: keep it looking like a field, not a disabled one.
          "flex items-center justify-between gap-2 pr-3 text-left [&:read-only:enabled]:bg-surface [&:read-only:enabled]:text-fg",
          className,
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate", !selected?.value && "text-fg-subtle")}>
          {selected?.label ?? placeholder ?? ""}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-fg-subtle" />
      </button>
      {open && (
        <div
          // Inside a <label>, a click would also "click" the field and open the list again.
          onClick={(e) => e.preventDefault()}
          // A tap in the list keeps focus in the search, so the keys (Escape too) still work.
          onMouseDown={(e) => {
            if (e.target !== search.current) e.preventDefault();
          }}
          className={cn(
            "absolute left-0 z-50 w-full min-w-[16rem] overflow-hidden rounded-xl border border-line bg-surface-raised shadow-pop",
            up ? "bottom-full mb-1.5" : "top-full mt-1.5",
          )}
        >
          <label className="flex items-center gap-2 border-b border-line px-3">
            <Search aria-hidden className="size-4 shrink-0 text-fg-subtle" />
            <span className="sr-only">Search {ariaLabel ?? labelName ?? ""}</span>
            <input
              ref={search}
              type="text"
              role="searchbox"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
              placeholder="Search"
              autoComplete="off"
              aria-controls={listId}
              aria-activedescendant={enabled[active] ? `${listId}-${enabled[active].value}` : undefined}
              className="h-11 w-full min-w-0 bg-transparent text-base text-fg outline-none placeholder:text-fg-subtle sm:text-sm"
            />
          </label>
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={ariaLabel ?? labelName}
            aria-labelledby={labelledBy}
            className="max-h-64 overflow-y-auto overscroll-contain p-1"
          >
            {shown.length === 0 && <li className="px-3 py-3 text-sm text-fg-muted">Nothing matches “{query}”.</li>}
            {shown.map((c) => {
              const heading = c.group && c.group !== lastGroup ? c.group : null;
              lastGroup = c.group;
              const index = enabled.indexOf(c);
              const on = c.value === current;
              return (
                <React.Fragment key={`${c.group}-${c.value}`}>
                  {heading && (
                    <li role="presentation" className="px-3 pb-1 pt-2.5 text-xs font-semibold text-fg-subtle">
                      {heading}
                    </li>
                  )}
                  <li
                    id={`${listId}-${c.value}`}
                    role="option"
                    aria-selected={on}
                    aria-disabled={c.disabled || undefined}
                    data-value={c.value}
                    data-index={index}
                    onPointerMove={() => index >= 0 && setActive(index)}
                    onClick={() => pick(c)}
                    className={cn(
                      "flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-fg",
                      index === active && index >= 0 && "bg-surface-subtle",
                      c.disabled && "cursor-not-allowed text-fg-subtle",
                    )}
                  >
                    <span className="min-w-0 flex-1">{c.label}</span>
                    {on && <Check aria-hidden className="size-4 shrink-0 text-brand-fg" />}
                  </li>
                </React.Fragment>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
});
