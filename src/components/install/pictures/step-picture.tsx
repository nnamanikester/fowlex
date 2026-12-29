import type { StepKey } from "@/lib/install/detect";
import { cn } from "@/lib/utils";

import { AddSquareIcon } from "./add-square-icon";
import { AddressBar } from "./address-bar";
import { BookIcon } from "./book-icon";
import { Chevron } from "./chevron";
import { Frame } from "./frame";
import { InstallIcon } from "./install-icon";
import { KebabIcon } from "./kebab-icon";
import { LinesIcon } from "./lines-icon";
import { MenuRow } from "./menu-row";
import { MoreIcon } from "./more-icon";
import { quiet } from "./style";
import { ShareIcon } from "./share-icon";
import { TabsIcon } from "./tabs-icon";
import { Tap } from "./tap";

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
