import * as React from "react";

import type { StepKey } from "@/lib/install/detect";
import { cn } from "@/lib/utils";

/**
 * The install steps' pictures: a small drawing of the real control to tap (Safari's Share, "•••",
 * Add to Home Screen, Add), so a farmer matches the picture to the phone, not the words. The icons
 * are drawn as Apple and Google draw them; the one to tap is in the phone's own blue with a ring
 * that breathes out once (none with reduced motion).
 */

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** iOS's Share: a box with an arrow up out of it. */
export function ShareIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <path d="M12 3.5v11" />
      <path d="M8.2 7.2 12 3.4l3.8 3.8" />
      <path d="M8.5 10H6.8A1.8 1.8 0 0 0 5 11.8v7.4A1.8 1.8 0 0 0 6.8 21h10.4a1.8 1.8 0 0 0 1.8-1.8v-7.4a1.8 1.8 0 0 0-1.8-1.8h-1.7" />
    </svg>
  );
}

/** "•••": Safari 26's menu by the address bar (and Edge's, and the apps'). */
export function MoreIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <circle cx="5.5" cy="12" r="1.9" />
      <circle cx="12" cy="12" r="1.9" />
      <circle cx="18.5" cy="12" r="1.9" />
    </svg>
  );
}

/** Add to Home Screen: a rounded square with a plus. */
export function AddSquareIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

/** Android's menu: three dots, one above the other. */
export function KebabIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <circle cx="12" cy="5.5" r="1.9" />
      <circle cx="12" cy="12" r="1.9" />
      <circle cx="12" cy="18.5" r="1.9" />
    </svg>
  );
}

/** Firefox's menu: three lines. */
export function LinesIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
    </svg>
  );
}

/** Install app on Android: a phone with an arrow down into it. */
function InstallIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M12 7.5v7M9 11.8l3 3 3-3" />
    </svg>
  );
}

/** Safari's bookmarks: an open book (in the toolbar, for context). */
function BookIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <path d="M12 6.5C10 5 7.5 4.5 4 4.8v13.4c3.5-.3 6 .2 8 1.7 2-1.5 4.5-2 8-1.7V4.8c-3.5-.3-6 .2-8 1.7Z" />
      <path d="M12 6.5v13.4" />
    </svg>
  );
}

/** Safari's tabs: two squares (in the toolbar, for context). */
function TabsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <rect x="4" y="8" width="12" height="12" rx="2.5" />
      <path d="M8 5.5A1.5 1.5 0 0 1 9.5 4h9A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5" />
    </svg>
  );
}

function Chevron({ back, className }: { back?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} {...stroke}>
      <path d={back ? "M14.5 6 8.5 12l6 6" : "M9.5 6l6 6-6 6"} />
    </svg>
  );
}

/** The control to tap: the phone's blue, a soft ring, and a single breath out. */
function Tap({
  children,
  className,
  round = false,
}: {
  children: React.ReactNode;
  className?: string;
  round?: boolean;
}) {
  return (
    <span
      className={cn(
        "ob-glow relative grid place-items-center bg-[#007aff]/10 text-[#007aff] ring-2 ring-[#007aff]/70 [--ob-glow:#007aff] dark:bg-[#0a84ff]/20 dark:text-[#4ea3ff] dark:ring-[#0a84ff]/80",
        round ? "rounded-full" : "rounded-xl",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A quiet piece of the phone around the control (an address bar, a menu row). */
const quiet = "text-fg-subtle/70";

/** The frame a picture sits in: the phone's own surface, centred. */
function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex h-[5.25rem] items-center justify-center gap-3 overflow-hidden rounded-2xl border border-line bg-surface-subtle/70 px-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The address bar, as a capsule with the farm's address in it. */
function AddressBar({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "flex h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-full bg-surface px-4 text-[13px] font-medium text-fg-muted shadow-card",
        className,
      )}
    >
      <span className="truncate">fowlex.com</span>
      {children}
    </span>
  );
}

/** A menu row: an icon at the right, as iOS's share sheet lists its actions. */
function MenuRow({
  label,
  icon,
  tap = false,
  className,
}: {
  label: string;
  icon: React.ReactNode;
  tap?: boolean;
  className?: string;
}) {
  const row = (
    <span className="flex h-10 w-full items-center justify-between gap-3 px-3.5 text-[14px] font-semibold">
      <span className={tap ? "text-fg" : quiet}>{label}</span>
      <span className={cn("shrink-0", !tap && quiet)}>{icon}</span>
    </span>
  );
  return tap ? (
    <Tap className={cn("w-full max-w-[16rem] bg-surface", className)}>{row}</Tap>
  ) : (
    <span className={cn("flex w-full max-w-[16rem]", className)}>{row}</span>
  );
}

/** The picture for one step. */
export function StepPicture({ step }: { step: StepKey }) {
  switch (step) {
    case "more-share":
      // Safari 26 (its compact bar, at the bottom by default): back, the address, then "•••"; Share
      // is the first thing in its menu.
      return (
        <Frame>
          <span className="flex items-center gap-2">
            <Chevron back className={cn("size-5 shrink-0", quiet)} />
            <AddressBar className="w-24 flex-none" />
            <Tap round className="size-10">
              <MoreIcon className="size-5" />
            </Tap>
          </span>
          <Chevron className={cn("size-4 shrink-0", quiet)} />
          <Tap className="h-10 gap-1.5 bg-surface px-3">
            <span className="flex items-center gap-1.5 text-[14px] font-semibold">
              <ShareIcon className="size-5" />
              <span className="text-fg">Share</span>
            </span>
          </Tap>
        </Frame>
      );
    case "share-bottom":
      // Safari before 26: the toolbar along the bottom, Share in the middle.
      return (
        <Frame className="justify-around">
          <Chevron back className={cn("size-6", quiet)} />
          <Chevron className={cn("size-6", quiet)} />
          <Tap className="size-11">
            <ShareIcon className="size-6" />
          </Tap>
          <BookIcon className={cn("size-6", quiet)} />
          <TabsIcon className={cn("size-6", quiet)} />
        </Frame>
      );
    case "share-top":
      // iPad: Share at the top right, beside the address bar.
      return (
        <Frame>
          <AddressBar />
          <Tap className="size-10">
            <ShareIcon className="size-5" />
          </Tap>
          <TabsIcon className={cn("size-5 shrink-0", quiet)} />
        </Frame>
      );
    case "share-chrome":
      // Chrome: Share sits in the address bar.
      return (
        <Frame>
          <AddressBar className="pr-1">
            <Tap round className="size-8 shrink-0">
              <ShareIcon className="size-[18px]" />
            </Tap>
          </AddressBar>
        </Frame>
      );
    case "share-edge":
    case "share-firefox":
    case "share-other": {
      // Edge (•••) and Firefox (☰): the menu, then Share. Others: their Share.
      const menu =
        step === "share-edge" ? (
          <MoreIcon className="size-5" />
        ) : step === "share-firefox" ? (
          <LinesIcon className="size-5" />
        ) : null;
      return (
        <Frame>
          {menu && (
            <>
              <Tap round className="size-10">
                {menu}
              </Tap>
              <Chevron className={cn("size-4 shrink-0", quiet)} />
            </>
          )}
          <Tap className="h-10 bg-surface px-3">
            <span className="flex items-center gap-1.5 text-[14px] font-semibold">
              <ShareIcon className="size-5" />
              <span className="text-fg">Share</span>
            </span>
          </Tap>
        </Frame>
      );
    }
    case "add-to-home":
      return (
        <Frame className="h-auto flex-col gap-1 py-2.5">
          <MenuRow label="Add Bookmark" icon={<BookIcon className="size-5" />} />
          <MenuRow tap label="Add to Home Screen" icon={<AddSquareIcon className="size-5" />} />
        </Frame>
      );
    case "add-web-app":
    case "add":
      // The last screen: Fowlex's icon and name, Open as Web App on (iOS 26), and Add at the top.
      return (
        <Frame className="h-auto flex-col items-stretch gap-2 py-2.5">
          <span className="flex items-center justify-between text-[14px]">
            <span className={quiet}>Cancel</span>
            <Tap className="h-8 bg-surface px-3">
              <span className="font-bold">Add</span>
            </Tap>
          </span>
          <span className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- the app's own icon, as the phone shows it */}
            <img src="/icons/icon-192.png" alt="" className="size-9 rounded-[10px] shadow-card" />
            <span className="text-[14px] font-semibold text-fg">Fowlex</span>
            {step === "add-web-app" && (
              <span className="ml-auto flex items-center gap-2 text-[13px] text-fg-muted">
                Open as Web App
                <span className="relative h-[22px] w-9 rounded-full bg-[#34c759]">
                  <span className="absolute right-[2px] top-[2px] size-[18px] rounded-full bg-white shadow" />
                </span>
              </span>
            )}
          </span>
        </Frame>
      );
    case "android-menu":
      return (
        <Frame>
          <AddressBar />
          <Tap round className="size-10">
            <KebabIcon className="size-5" />
          </Tap>
        </Frame>
      );
    case "android-install":
      return (
        <Frame className="h-auto flex-col gap-1 py-2.5">
          <MenuRow label="Bookmarks" icon={<BookIcon className="size-5" />} />
          <MenuRow tap label="Install app" icon={<InstallIcon className="size-5" />} />
        </Frame>
      );
    case "android-confirm":
      return (
        <Frame className="h-auto flex-col items-stretch gap-2 py-2.5">
          <span className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- the app's own icon, as the phone shows it */}
            <img src="/icons/icon-192.png" alt="" className="size-9 rounded-full shadow-card" />
            <span className="text-[14px] font-semibold text-fg">Install Fowlex?</span>
          </span>
          <span className="flex items-center justify-end gap-3 text-[14px]">
            <span className={quiet}>Cancel</span>
            <Tap className="h-8 bg-surface px-3">
              <span className="font-bold">Install</span>
            </Tap>
          </span>
        </Frame>
      );
  }
}
