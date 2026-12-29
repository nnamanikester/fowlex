// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HomeScreenRow } from "./home-screen-row";
import { resetOffer } from "@/lib/install/client";
import { browseAs, browseAsComputer, UA } from "@/test/user-agents";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

afterEach(() => {
  cleanup();
  browseAsComputer();
  resetOffer();
  vi.unstubAllGlobals();
});

/** Opens the steps from setup's done-screen row, and reads them as a person would. */
function openSteps() {
  render(<HomeScreenRow />);
  fireEvent.click(screen.getByRole("button", { name: /Put Fowlex on your home screen/ }));
  const sheet = screen.getByRole("dialog");
  const steps = within(sheet)
    .queryAllByRole("listitem")
    .map((li) => [...li.querySelectorAll("p > span:not(.sr-only)")].map((part) => part.textContent).join(" — "));
  return { sheet, steps };
}

describe("putting Fowlex on the home screen", () => {
  it("isn't offered on a computer, or once it's on the home screen", () => {
    render(<HomeScreenRow />);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    browseAs(UA.iphone26, { standalone: true });
    render(<HomeScreenRow />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("on iOS 26: ••• then Share, Add to Home Screen, then Add with Open as Web App on", () => {
    browseAs(UA.iphone26);
    const { sheet, steps } = openSteps();
    expect(within(sheet).getByRole("heading", { name: "Add to your home screen" })).toBeTruthy();
    expect(
      within(sheet).getByText("Opens like an app, one tap from your home screen, and keeps working with no signal."),
    ).toBeTruthy();
    expect(steps).toEqual([
      "Tap ••• then Share — Next to the address bar, at the bottom of the screen.",
      "Tap Add to Home Screen — Scroll down the list if you don't see it.",
      "Tap Add — Keep Open as Web App switched on.",
    ]);
    // Each step is a picture of the real control (an inline drawing, not read out).
    expect(sheet.querySelectorAll("li svg").length).toBeGreaterThanOrEqual(3);
  });

  it("on older iOS: Share in the bottom bar, Add to Home Screen, Add", () => {
    browseAs(UA.iphone17);
    expect(openSteps().steps).toEqual([
      "Tap Share — In the bar at the bottom of the screen.",
      "Tap Add to Home Screen — Scroll down the list if you don't see it.",
      "Tap Add — At the top right. That's it.",
    ]);
  });

  it("on an iPad: Share at the top right", () => {
    browseAs(UA.ipad, { maxTouchPoints: 5 });
    expect(openSteps().steps[0]).toBe("Tap Share — At the top right of the screen.");
  });

  it("in Chrome on iOS: its Share in the address bar", () => {
    browseAs(UA.chromeIos);
    expect(openSteps().steps[0]).toBe("Tap Share — In the address bar.");
  });

  it("closes", () => {
    browseAs(UA.iphone18);
    const { sheet } = openSteps();
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    expect(screen.getByRole("dialog", { hidden: true }).hasAttribute("open")).toBe(false);
  });

  it("in WhatsApp's browser: open it in Safari first, or copy the link", async () => {
    browseAs(UA.whatsappIos);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const { sheet, steps } = openSteps();
    expect(steps).toEqual([]);
    expect(within(sheet).getByRole("heading", { name: "Open this page in Safari first" })).toBeTruthy();
    expect(sheet.textContent).toMatch(/Tap ••• or Share in this app, then Open in Safari/);
    expect((within(sheet).getByLabelText("Link to this page") as HTMLInputElement).value).toBe(window.location.href);
    await act(async () => fireEvent.click(within(sheet).getByRole("button", { name: "Copy link" })));
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(within(sheet).getByRole("status").textContent).toBe("Now open Safari and paste it into the address bar.");
    expect(within(sheet).getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("says to press and hold the link when the app's browser won't copy", async () => {
    browseAs(UA.instagramIos);
    vi.stubGlobal(
      "navigator",
      Object.assign(Object.create(navigator), {
        clipboard: {
          writeText: async () => {
            throw new Error("denied");
          },
        },
      }),
    );
    const { sheet } = openSteps();
    await act(async () => fireEvent.click(within(sheet).getByRole("button", { name: "Copy link" })));
    expect(within(sheet).getByRole("status").textContent).toBe("Press and hold the link to copy it.");
  });

  it("in an Android app's browser: Chrome first", () => {
    browseAs(UA.androidFacebook);
    const { sheet } = openSteps();
    expect(within(sheet).getByRole("heading", { name: "Open this page in Chrome first" })).toBeTruthy();
  });

  it("on Android without the browser's offer: its menu, Install app, Install", () => {
    browseAs(UA.androidFirefox);
    expect(openSteps().steps).toEqual([
      "Tap the menu ⋮ — At the top right of your browser.",
      "Tap Install app — It may say Add to Home screen.",
      "Tap Install — That's it.",
    ]);
  });

  it("on Android with Chrome's offer: a real Install Fowlex button that shows Chrome's own box", async () => {
    browseAs(UA.androidChrome);
    render(<HomeScreenRow />);
    const prompt = vi.fn(async () => undefined);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    act(() => void window.dispatchEvent(event));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Install Fowlex/ })));
    expect(prompt).toHaveBeenCalledOnce();
    // No steps: the browser's own box did it.
    expect(screen.queryByRole("dialog")).toBeNull();
    // Installed: the row goes.
    expect(screen.queryByRole("button", { name: /Install Fowlex/ })).toBeNull();
  });
});
