// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OnboardingShell } from "./flow";
import { SIGNUP_SCREENS } from "@/lib/onboarding/rules";

vi.mock("next/image", () => ({ default: (p: { alt: string }) => <span>{p.alt}</span> }));
afterEach(cleanup);

describe("the onboarding frame", () => {
  it("walks the five sections: the done ones ticked, the current one marked", () => {
    render(
      <OnboardingShell screen="keeps" order={SIGNUP_SCREENS}>
        <p>Question</p>
      </OnboardingShell>,
    );
    const list = within(screen.getByRole("list", { name: "Your progress" }));
    expect(list.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "You, done",
      "Your business",
      "Your farm",
      "Getting paid",
      "Your team",
    ]);
    expect(list.getByText("Your business").closest("li")!.getAttribute("aria-current")).toBe("step");
    // And the bar on a phone says the same.
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("Your business: part 2 of 5");
  });

  it("shows no progress on the welcome, and a hairline under the top bar once the page scrolls", () => {
    render(
      <OnboardingShell>
        <p>Welcome</p>
      </OnboardingShell>,
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
    const header = document.querySelector("header")!;
    expect(header.className).toContain("border-transparent");
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 120, configurable: true });
      window.dispatchEvent(new Event("scroll"));
    });
    expect(header.className).toContain("border-line");
  });
});
