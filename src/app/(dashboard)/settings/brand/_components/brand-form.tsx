"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Palette as PaletteIcon, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { BrandPreview } from "./brand-preview";
import { colourFromLogo } from "./logo-colour";
import {
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  nextAction,
  type Option,
  Question,
  useFlow,
} from "@/components/flow";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/auth/client";
import { normaliseHex } from "@/lib/brand/colour";
import { brandPalette, type BrandSetting, PRESETS, THEMES } from "@/lib/brand/palette";
import { validateBrand } from "@/lib/brand/rules";
import { useAction } from "@/lib/use-action";

/** What the flow holds: colours as typed, so a half-typed code isn't lost. */
type Draft = { primary: string; accent: string; theme: string | null };

const draftOf = (b: BrandSetting): Draft => ({ primary: b.primary ?? "", accent: b.accent ?? "", theme: b.theme });

const FOWLEX: [string, string] = ["#0E212A", "#BA2234"];

/** Two colours side by side, as a theme's mark. */
function Swatches({ colours }: { colours: [string, string | null] }) {
  return (
    <span aria-hidden className="flex">
      <span className="size-7 rounded-full border-2 border-white shadow-button" style={{ background: colours[0] }} />
      {colours[1] && (
        <span
          className="-ml-2 size-7 rounded-full border-2 border-white shadow-button"
          style={{ background: colours[1] }}
        />
      )}
    </span>
  );
}

/** "Meadow", "Fowlex's own", "your own: #1F6F43 with #E0A526 for small touches". */
export function coloursWords(b: BrandSetting) {
  const theme = THEMES.find((t) => t.id === b.theme);
  if (theme) return `the ${theme.name} theme`;
  if (!b.primary) return "Fowlex's own colours";
  const named = (hex: string) => {
    const preset = PRESETS.find((p) => p.hex === hex);
    return preset ? `${preset.name} (${hex})` : hex;
  };
  return `${named(b.primary)}${b.accent ? ` with ${named(b.accent)} for small touches` : ""}`;
}

/**
 * The business's own colours (owners): what they are now, how they look where customers see them,
 * and "Change your colours", a short flow (docs/flows.md, "Settings and account"): a ready theme,
 * Fowlex's own, or their own main colour (a preset, a code, or the one in the logo) and an accent.
 */
export function BrandForm({ initial, name, logoUrl }: { initial: BrandSetting; name: string; logoUrl: string | null }) {
  const router = useRouter();
  const [saved, setSaved] = React.useState(initial);
  const [changing, setChanging] = React.useState(false);
  const palette = brandPalette(saved);
  return (
    <div className="space-y-6">
      <Panel
        title="Your colours"
        description="On your invoices, emails, order page and customer portal, and as the accent in your team's app."
        actions={
          <Button size="sm" onClick={() => setChanging(true)}>
            <PaletteIcon className="size-4" aria-hidden /> Change your colours
          </Button>
        }
      >
        <p className="flex items-center gap-3 text-base font-semibold text-fg">
          <Swatches colours={saved.primary ? [saved.primary, saved.accent] : FOWLEX} />
          <span>
            {saved.theme || !saved.primary
              ? coloursWords(saved).replace(/^the /, "The ")
              : `Your own: ${coloursWords(saved)}`}
          </span>
        </p>
      </Panel>
      <Panel title="Preview" description="How your colours look where customers see them.">
        <BrandPreview palette={palette} name={name} />
      </Panel>
      {changing && (
        <ColoursFlow
          initial={saved}
          name={name}
          logoUrl={logoUrl}
          onClose={() => setChanging(false)}
          onSaved={(result) => {
            setSaved(result);
            setChanging(false);
            toast.success("Colours saved.");
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

type Step = "which" | "main" | "accent" | "check";
type Which = "fowlex" | "own" | (typeof THEMES)[number]["id"];

const WHICH: Option<Which>[] = [
  { value: "fowlex", title: "Fowlex's own", detail: "Charcoal and red", icon: <Swatches colours={FOWLEX} /> },
  ...THEMES.map((t) => ({
    value: t.id,
    title: t.name,
    detail: "A ready theme",
    icon: <Swatches colours={[t.primary, t.accent]} />,
  })),
  { value: "own", title: "My own colours", detail: "A main colour, and an accent if you like", icon: <PaletteIcon /> },
];

const whichOf = (b: BrandSetting): Which => (b.theme ? (b.theme as Which) : b.primary ? "own" : "fowlex");

/** The colour presets, a tap each, the chosen one ticked. */
function Presets({ value, onChoose, label }: { value: string; onChoose: (hex: string) => void; label: string }) {
  const chosen = normaliseHex(value);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2.5">
      {PRESETS.map((p) => (
        <button
          key={p.hex}
          type="button"
          aria-label={`${p.name} ${p.hex}`}
          aria-pressed={chosen === p.hex}
          title={p.name}
          onClick={() => onChoose(p.hex)}
          className="focus-ring grid size-12 place-items-center rounded-full border border-line shadow-button"
          style={{ background: p.hex }}
        >
          {chosen === p.hex && <Check className="size-5 text-white drop-shadow" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

/** A colour code box with a swatch beside it, and the system picker behind the swatch. */
function ColourInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  invalid,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  invalid?: boolean;
}) {
  const hex = normaliseHex(value);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-fg">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <span
          className="relative size-14 shrink-0 cursor-pointer rounded-xl border border-line-strong"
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
          id={id}
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          maxLength={7}
          aria-invalid={invalid || undefined}
          className="h-14 font-mono text-xl uppercase sm:text-xl"
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

/**
 * Changing the colours, one question a screen: which colours (Fowlex's own, a ready theme, or their
 * own); for their own, the main colour then an accent (none usually); then the preview and the
 * sentence, and Save.
 */
export function ColoursFlow({
  initial,
  name,
  logoUrl,
  onClose,
  onSaved,
}: {
  initial: BrandSetting;
  name: string;
  logoUrl: string | null;
  onClose: () => void;
  onSaved: (saved: BrandSetting) => void;
}) {
  const [which, setWhich] = React.useState<Which | null>(null);
  const [draft, setDraft] = React.useState<Draft>(() => draftOf(initial));
  const [tried, setTried] = React.useState(false);
  const [logoNote, setLogoNote] = React.useState<string | null>(null);
  const [reading, setReading] = React.useState(false);
  const action = useAction();
  const order: readonly Step[] = which === "own" ? ["which", "main", "accent", "check"] : ["which", "check"];
  const flow = useFlow(order);

  const { values, errors } = validateBrand(draft);
  const palette = brandPalette(values);
  const blocker =
    flow.at === "main"
      ? !draft.primary.trim()
        ? "Choose a colour, or type its code."
        : errors.primary
      : flow.at === "accent"
        ? errors.accent
        : undefined;
  const change = (next: Partial<Draft>) => {
    action.clear();
    setDraft((d) => ({ ...d, theme: null, ...next }));
  };

  const choose = (w: Which) => {
    action.clear();
    setWhich(w);
    const theme = THEMES.find((t) => t.id === w);
    if (theme) setDraft({ primary: theme.primary, accent: theme.accent, theme: theme.id });
    else if (w === "fowlex") setDraft({ primary: "", accent: "", theme: null });
    else setDraft((d) => (d.theme || !d.primary ? { primary: "", accent: "", theme: null } : d));
    flow.go(w === "own" ? "main" : "check");
  };
  const next = () => {
    setTried(true);
    if (blocker) return;
    setTried(false);
    flow.next();
  };
  const suggest = async () => {
    if (!logoUrl) return;
    setReading(true);
    const hex = await colourFromLogo(logoUrl);
    setReading(false);
    if (hex) {
      change({ primary: hex });
      setLogoNote(`Your logo's main colour is ${hex}.`);
    } else setLogoNote("We couldn't find a colour in your logo. Choose one here instead.");
  };
  const save = () =>
    void action.run(() => apiRequest<BrandSetting>("/api/settings/brand", "PATCH", draft), { onSuccess: onSaved });

  const problem = action.failure?.message ?? (tried ? blocker : undefined);
  return (
    <FlowSheet
      title="Change your colours"
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={which ? order.length : null}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={action.busy}
          problem={problem}
          primary={
            flow.at === "which"
              ? null
              : flow.at === "check"
                ? { label: "Save colours", onClick: save, loading: action.busy }
                : nextAction(next)
          }
        />
      }
    >
      {flow.at === "which" && (
        <Question title="Which colours?" hint="Fowlex works out the lighter and darker shades, and the text on each.">
          <ChoiceStep options={WHICH} value={which} usual={whichOf(initial)} onChoose={choose} />
        </Question>
      )}
      {flow.at === "main" && (
        <Question title="Your main colour?" hint="Tap one, type its code, or take it from your logo.">
          <div className="space-y-5">
            <Presets label="Main colour presets" value={draft.primary} onChoose={(hex) => change({ primary: hex })} />
            <ColourInput
              id="primary"
              label="Main colour"
              value={draft.primary}
              placeholder="#1F6F43"
              invalid={tried && !!blocker}
              onChange={(v) => change({ primary: v })}
            />
            {logoUrl && (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" changes={false} loading={reading} onClick={() => void suggest()}>
                  <Sparkles className="size-4" aria-hidden />
                  Take it from my logo
                </Button>
                {logoNote && (
                  <p aria-live="polite" className="text-sm text-fg-muted">
                    {logoNote}
                  </p>
                )}
              </div>
            )}
            <div aria-live="polite">
              {palette?.primary &&
                (palette.primary.textSafe ? (
                  <p className="text-sm text-fg-muted">
                    It reads well as text, so links and headings can use it as it is.
                  </p>
                ) : (
                  <p
                    role="note"
                    className="rounded-lg border border-warning-line bg-warning-subtle p-3 text-sm text-warning-fg"
                  >
                    <strong className="font-semibold">
                      This colour is light, so it&apos;s used for fills and accents only, never for text.
                    </strong>{" "}
                    Text in your colour uses a darker shade, {palette.primary.text}, so it stays easy to read.
                  </p>
                ))}
            </div>
          </div>
        </Question>
      )}
      {flow.at === "accent" && (
        <Question title="An accent for small touches?" hint="Bullets, the edge of notes, the order button.">
          <div className="space-y-5">
            <ChoiceStep
              options={[{ value: "none", title: "No accent", detail: "Use the main colour" }]}
              value={draft.accent ? null : "none"}
              usual="none"
              onChoose={() => change({ accent: "" })}
            />
            <Presets label="Accent presets" value={draft.accent} onChoose={(hex) => change({ accent: hex })} />
            <ColourInput
              id="accent"
              label="Accent"
              value={draft.accent}
              placeholder="None"
              invalid={tried && !!blocker}
              onChange={(v) => change({ accent: v })}
            />
          </div>
        </Question>
      )}
      {flow.at === "check" && (
        <Question title="How does it look?">
          <div className="space-y-5">
            <BrandPreview palette={palette} name={name} />
            <ConfirmSentence>
              Your invoices, emails, order page and portal use {coloursWords(values)}.
            </ConfirmSentence>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
