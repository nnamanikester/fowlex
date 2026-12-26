// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AnswerRow, Answers, QuestionSheet } from "./one-question";
import { CanChangeProvider } from "@/lib/read-only";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

afterEach(cleanup);

describe("one-question cards", () => {
  it("list answers under a heading, each a tap to change, and say when one isn't set", () => {
    const change = vi.fn();
    render(
      <Answers title="Invoices" description="Numbering and days to pay.">
        <AnswerRow label="Days to pay" value="14 days" hint="Unless a contract says otherwise." onChange={change} />
        <AnswerRow label="Bank" value="" empty="Not set" onChange={change} />
        <AnswerRow label="Plan" value="Pro" />
      </Answers>,
    );
    expect(screen.getByRole("region", { name: "Invoices" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Days to pay\s*14 days/ }));
    expect(change).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /^Bank\s*Not set/ })).toBeTruthy();
    // Only shown: no button.
    expect(screen.queryByRole("button", { name: /Plan/ })).toBeNull();
    expect(screen.getByText("Pro")).toBeTruthy();
  });

  it("don't open while the business only reads: they say why and show the plans", () => {
    const change = vi.fn();
    const blocked = vi.fn();
    render(
      <CanChangeProvider value={{ canChange: false, blocked }}>
        <AnswerRow label="Name" value="North site" onChange={change} />
      </CanChangeProvider>,
    );
    const row = screen.getByRole("button", { name: /Name/ });
    expect(row.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(row);
    expect(change).not.toHaveBeenCalled();
    expect(blocked).toHaveBeenCalled();
  });

  it("ask one question in a sheet named for the action, with Back and Save", () => {
    const save = vi.fn();
    const back = vi.fn();
    render(
      <QuestionSheet
        title="Rename the farm"
        question="What's the farm called?"
        hint="As your team knows it."
        onClose={() => {}}
        onBack={back}
        problem="Give the farm a name."
        save={{ label: "Save", onClick: save }}
      >
        <input aria-label="Name" />
      </QuestionSheet>,
    );
    expect(screen.getByRole("heading", { name: "Rename the farm" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What's the farm called?" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Give the farm a name.");
    // One question: no progress to show.
    expect(screen.queryByText(/Step 1/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(back).toHaveBeenCalled();
    expect(save).toHaveBeenCalled();
  });
});
