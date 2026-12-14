"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { BrandPreview } from "./brand-preview";
import { colourFromLogo } from "./logo-colour";
import { Field } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { normaliseHex } from "@/lib/brand/colour";
import { brandPalette, type BrandSetting, PRESETS, THEMES } from "@/lib/brand/palette";
import { validateBrand } from "@/lib/brand/rules";
import { cn } from "@/lib/utils";

/** What the form holds: colours as typed, so a half-typed code isn't lost. */
type Draft = { primary: string; accent: string; theme: string | null };

const draftOf = (b: BrandSetting): Draft => ({ primary: b.primary ?? "", accent: b.accent ?? "", theme: b.theme });

/**
 * The business's own colours (owners): a ready theme, or a main colour (a preset, a code, or the
 * one in its logo) and an optional accent. Fowlex works out the shades and the text on them; a
 * colour too pale for text is said to be for fills and accents only. The preview follows along.
 */
export function BrandForm({ initial, name, logoUrl }: { initial: BrandSetting; name: string; logoUrl: string | null }) {
  const router = useRouter();
  const [saved, setSaved] = React.useState(() => draftOf(initial));
  const [draft, setDraft] = React.useState(saved);
  const [touched, setTouched] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [serverError, setServerError] = React.useState<{ field?: string; message: string } | null>(null);
  const [logoNote, setLogoNote] = React.useState<string | null>(null);
  const [reading, setReading] = React.useState(false);

  const { values, errors } = validateBrand(draft);
  // The preview shows the last colours that make sense: a half-typed code doesn't blank it.
  const palette = brandPalette(values);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const error = (key: keyof Draft) =>
    (serverError?.field === key ? serverError.message : undefined) ?? (touched ? errors[key] : undefined);

  const change = (next: Partial<Draft>) => {
    setServerError(null);
    setDraft((d) => ({ ...d, theme: null, ...next }));
  };

  const suggest = async () => {
    if (!logoUrl) return;
    setReading(true);
    const hex = await colourFromLogo(logoUrl);
    setReading(false);
    if (hex) {
      change({ primary: hex });
      setLogoNote(`Your logo's main colour is ${hex}.`);
    } else setLogoNote("We couldn't find a colour in your logo. Choose one below instead.");
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    setSaving(true);
    try {
      const result = await apiRequest<BrandSetting>("/api/settings/brand", "PATCH", draft);
      const next = draftOf(result);
      setSaved(next);
      setDraft(next);
      setTouched(false);
      toast.success("Colours saved.");
      router.refresh();
    } catch (err) {
      const problem = err as AuthError;
      if (problem.field) setServerError({ field: problem.field, message: problem.message });
      else toast.error(problem.message);
    } finally {
      setSaving(false);
    }
  };

  const primary = palette?.primary;
  const chosen = normaliseHex(draft.primary);

  return (
    <form noValidate onSubmit={save} className="space-y-6">
      <Panel
        title="Ready themes"
        description="A main colour and an accent that go well together. Or choose your own below."
      >
        <div role="radiogroup" aria-label="Ready themes" className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <ThemeChoice
            label="Fowlex"
            colours={["#0E212A", "#BA2234"]}
            checked={!draft.primary && !draft.accent}
            onChoose={() => change({ primary: "", accent: "" })}
          />
          {THEMES.map((t) => (
            <ThemeChoice
              key={t.id}
              label={t.name}
              colours={[t.primary, t.accent]}
              checked={draft.theme === t.id}
              onChoose={() => {
                setServerError(null);
                setDraft({ primary: t.primary, accent: t.accent, theme: t.id });
              }}
            />
          ))}
        </div>
      </Panel>

      <Panel title="Your colours" description="Fowlex works out the lighter and darker shades, and the text on each.">
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                id="primary"
                label="Main colour"
                error={error("primary")}
                hint="On your invoices, emails, order page and customer portal, and as the accent in your team's app."
              >
                {(a11y) => (
                  <ColourInput
                    {...a11y}
                    value={draft.primary}
                    placeholder="#1F6F43"
                    onChange={(v) => change({ primary: v })}
                    onBlur={() => setTouched(true)}
                  />
                )}
              </Field>
              <Field
                id="accent"
                label="Accent (optional)"
                error={error("accent")}
                hint="For small touches: bullets, the edge of notes, the order button. Empty: the main colour."
              >
                {(a11y) => (
                  <ColourInput
                    {...a11y}
                    value={draft.accent}
                    placeholder="None"
                    onChange={(v) => change({ accent: v })}
                    onBlur={() => setTouched(true)}
                  />
                )}
              </Field>
            </div>
            <div role="group" aria-label="Main colour presets" className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.hex}
                  type="button"
                  aria-label={`${p.name} ${p.hex}`}
                  aria-pressed={chosen === p.hex}
                  title={p.name}
                  onClick={() => change({ primary: p.hex })}
                  className="focus-ring grid size-9 place-items-center rounded-full border border-line shadow-button"
                  style={{ background: p.hex }}
                >
                  {chosen === p.hex && <Check className="size-4" style={{ color: palette?.primary.ink }} aria-hidden />}
                </button>
              ))}
            </div>
            {logoUrl && (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" size="sm" loading={reading} onClick={() => void suggest()}>
                  <Sparkles className="size-4" aria-hidden />
                  Suggest from my logo
                </Button>
                {logoNote && (
                  <p aria-live="polite" className="text-sm text-fg-muted">
                    {logoNote}
                  </p>
                )}
              </div>
            )}
          </div>

          <div aria-live="polite">
            {primary &&
              (primary.textSafe ? (
                <p className="text-sm text-fg-muted">
                  Your main colour reads well as text, so links and headings can use it as it is.
                </p>
              ) : (
                <p role="note" className="rounded-lg border border-warning-line bg-warning-subtle p-3 text-sm text-warning-fg">
                  <strong className="font-semibold">This colour is light, so it&apos;s used for fills and accents only, never
                  for text.</strong>{" "}
                  Text in your colour uses a darker shade, {primary.text}, so it stays easy to read.
                </p>
              ))}
          </div>
        </div>
      </Panel>

      <Panel title="Preview" description="How your colours look where customers see them.">
        <BrandPreview palette={palette} name={name} />
      </Panel>

      <div className="sticky bottom-16 z-20 -mx-4 border-t border-line bg-canvas/90 backdrop-blur-md md:-mx-8 lg:bottom-0">
        <div className="flex items-center justify-end gap-2 px-4 py-3 md:px-8">
          {dirty && <span className="mr-auto text-sm text-fg-muted">You have unsaved changes.</span>}
          <Button
            variant="ghost"
            disabled={!dirty || saving}
            onClick={() => {
              setDraft(saved);
              setTouched(false);
              setServerError(null);
            }}
          >
            Discard
          </Button>
          <Button type="submit" loading={saving} disabled={!dirty} reason="Nothing has changed yet.">
            Save colours
          </Button>
        </div>
      </div>
    </form>
  );
}

/** A colour code box with a swatch beside it, and the system picker behind the swatch. */
function ColourInput({
  value,
  onChange,
  onBlur,
  placeholder,
  ...a11y
}: {
  id: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  const hex = normaliseHex(value);
  return (
    <div className="flex items-center gap-2">
      <span
        className="relative size-11 shrink-0 cursor-pointer rounded-lg border border-line-strong"
        style={{ background: hex ?? "transparent" }}
      >
        <input
          type="color"
          value={hex?.toLowerCase() ?? "#000000"}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="absolute inset-0 cursor-pointer opacity-0"
          tabIndex={-1}
          aria-hidden
        />
      </span>
      <Input
        {...a11y}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        maxLength={7}
        className="font-mono uppercase placeholder:font-sans placeholder:normal-case"
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
      />
    </div>
  );
}

function ThemeChoice({
  label,
  colours,
  checked,
  onChoose,
}: {
  label: string;
  colours: [string, string];
  checked: boolean;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onChoose}
      className={cn(
        "focus-ring flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-semibold transition-colors",
        checked ? "border-brand bg-brand-subtle text-fg" : "border-line bg-surface text-fg hover:border-line-strong",
      )}
    >
      <span aria-hidden className="flex">
        <span className="size-5 rounded-full border border-white" style={{ background: colours[0] }} />
        <span className="-ml-1.5 size-5 rounded-full border border-white" style={{ background: colours[1] }} />
      </span>
      {label}
    </button>
  );
}
