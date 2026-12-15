"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";

import { MoreIcon, ShareIcon, StepPicture } from "./pictures";
import { Stagger } from "@/components/onboarding/motion";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { promptInstall, useInstall } from "@/lib/install/client";
import { type Guide, guideFor, isMobile } from "@/lib/install/detect";
import { STEP_WORDS, WHY } from "@/lib/install/steps";
import { cn } from "@/lib/utils";

/**
 * Putting Fowlex on the home screen, wherever it's offered (setup's done screen, the getting-started
 * card, the banner): `start()` asks Android's browser to show its own install box when it offered
 * one, or opens the sheet with the steps for this phone. Nothing on a computer, nothing once it's
 * installed, and nothing until the page knows which browser it's in.
 */
export function useInstallFlow() {
  const install = useInstall();
  const [open, setOpen] = React.useState(false);
  const guide: Guide = install ? guideFor(install.env, install.canPrompt) : { kind: "none" };
  const available = !!install && isMobile(install.env) && !install.env.installed && guide.kind !== "none";
  const start = React.useCallback(async () => {
    if (guide.kind === "prompt") return void (await promptInstall());
    setOpen(true);
  }, [guide.kind]);
  return {
    install,
    guide,
    available,
    /** "Install Fowlex" where the browser installs it for us; otherwise the steps. */
    label: guide.kind === "prompt" ? "Install Fowlex" : "Put Fowlex on your home screen",
    start,
    sheet: <InstallSheet open={open} onClose={() => setOpen(false)} guide={guide} />,
  };
}

/** The steps for this phone, three of them, each a picture of what to tap. */
export function InstallSheet({ open, onClose, guide }: { open: boolean; onClose: () => void; guide: Guide }) {
  if (guide.kind === "open-in")
    return (
      <Sheet fit open={open} onClose={onClose} title={`Open this page in ${guide.browser} first`} subtitle={WHY}>
        <OpenIn browser={guide.browser} />
      </Sheet>
    );
  return (
    <Sheet fit open={open} onClose={onClose} title="Add to your home screen" subtitle={WHY}>
      {guide.kind === "steps" && (
        <Stagger as="ol" from={0} className="space-y-4" aria-label="Steps">
          {guide.steps.map((step, i) => (
            <div key={step} className="space-y-2.5">
              <StepPicture step={step} />
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-subtle text-sm font-bold text-brand-fg"
                >
                  {i + 1}
                </span>
                <p className="min-w-0 pt-0.5">
                  <span className="sr-only">Step {i + 1}: </span>
                  <span className="block text-[15px] font-semibold text-fg">
                    <Words text={STEP_WORDS[step].title} />
                  </span>
                  <span className="block text-sm text-fg-muted">
                    <Words text={STEP_WORDS[step].detail} />
                  </span>
                </p>
              </div>
            </div>
          ))}
        </Stagger>
      )}
    </Sheet>
  );
}

/**
 * A browser inside another app (WhatsApp, Instagram, Facebook) can't add to the home screen: open
 * the page in Safari (Chrome on Android) first, from the app's menu, or copy the link across.
 */
function OpenIn({ browser }: { browser: "Safari" | "Chrome" }) {
  const [copied, setCopied] = React.useState<"yes" | "no" | null>(null);
  const link = typeof window === "undefined" ? "" : window.location.href;
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
    } catch {
      // Some apps' browsers refuse the clipboard: the link is there to press and hold.
      setCopied("no");
    }
  }
  return (
    <Stagger from={0} className="space-y-5">
      <div
        aria-hidden
        className="flex h-[5.25rem] items-center justify-center gap-3 rounded-2xl border border-line bg-surface-subtle/70 px-4"
      >
        <span className="flex items-center gap-2 text-fg-subtle/70">
          <MoreIcon className="size-5" />
          <span className="text-sm">or</span>
          <ShareIcon className="size-5" />
        </span>
        <span className="text-fg-subtle/70">›</span>
        <span className="ob-glow flex h-10 items-center gap-2 rounded-xl bg-surface px-3 text-[14px] font-semibold text-fg ring-2 ring-[#007aff]/70 [--ob-glow:#007aff] dark:ring-[#0a84ff]/80">
          <Compass className="size-5 text-[#007aff] dark:text-[#4ea3ff]" />
          Open in {browser}
        </span>
      </div>
      <p className="text-[15px] leading-6 text-fg">
        This app&apos;s browser can&apos;t add Fowlex to your home screen. Tap <Words text="•••" /> or <b>Share</b> in
        this app, then <b>Open in {browser}</b> (it may say Open in browser).
      </p>
      <div className="space-y-2">
        <p className="text-sm text-fg-muted">Or copy the link and paste it into {browser}:</p>
        <div className="flex items-center gap-2">
          <input
            readOnly
            value={link}
            aria-label="Link to this page"
            onFocus={(e) => e.currentTarget.select()}
            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm text-fg-muted"
          />
          <Button variant="secondary" onClick={copy} className={cn(copied === "yes" && "text-success-fg")}>
            {copied === "yes" ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied === "yes" ? "Copied" : "Copy link"}
          </Button>
        </div>
        <p role="status" className="text-sm text-fg-muted">
          {copied === "yes"
            ? `Now open ${browser} and paste it into the address bar.`
            : copied === "no"
              ? "Press and hold the link to copy it."
              : ""}
        </p>
      </div>
    </Stagger>
  );
}

/**
 * Words with "•••" drawn as the button looks (the font's bullets are tiny): a small pill with
 * three round dots. Screen readers still read the words as written.
 */
function Words({ text }: { text: string }) {
  const parts = text.split("•••");
  return parts.map((part, i) => (
    <React.Fragment key={i}>
      {i > 0 && (
        <>
          <span
            aria-hidden
            className="mx-0.5 inline-flex h-5 items-center rounded-full bg-surface-muted px-1.5 align-[-3px] text-fg"
          >
            <MoreIcon className="size-4" />
          </span>
          <span className="sr-only">•••</span>
        </>
      )}
      {part}
    </React.Fragment>
  ));
}

/** Safari's compass (and a browser in general). */
function Compass({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth={1.9}>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8 4.8-2.2Z" fill="currentColor" strokeLinejoin="round" />
    </svg>
  );
}
