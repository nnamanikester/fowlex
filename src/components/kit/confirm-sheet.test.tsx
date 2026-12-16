// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConfirmSheet } from "./confirm-sheet";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
afterEach(cleanup);

function Harness(props: Partial<React.ComponentProps<typeof ConfirmSheet>> & { onConfirm: (r: string) => unknown }) {
  const [open, setOpen] = React.useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open again</button>
      <ConfirmSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Refund ₦12,500"
        consequences={["₦12,500 goes back to the card ending 4242.", "The owner is emailed."]}
        confirmLabel="Refund ₦12,500"
        {...props}
        onConfirm={props.onConfirm as (r: string) => Promise<unknown>}
      />
    </>
  );
}

const sheet = () => screen.getByRole("dialog");
const confirm = (name = "Refund ₦12,500") => within(sheet()).getByRole("button", { name });

describe("a confirm sheet", () => {
  it("shows what happens, and waits for a reason of ten characters before it acts", async () => {
    const onConfirm = vi.fn(async () => undefined);
    render(<Harness onConfirm={onConfirm} />);
    expect(within(sheet()).getByText("₦12,500 goes back to the card ending 4242.")).toBeTruthy();
    expect(within(sheet()).getByText("The owner is emailed.")).toBeTruthy();

    fireEvent.click(confirm());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(within(sheet()).getByText("10 more to go")).toBeTruthy();

    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Charged twice" } });
    expect(within(sheet()).getByText("13 characters")).toBeTruthy();
    fireEvent.click(confirm());
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("Charged twice"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("stays open with the error when it fails, and starts afresh when opened again", async () => {
    const onConfirm = vi.fn(async () => {
      throw { status: 409, code: "x", message: "Paystack refused the refund." };
    });
    render(<Harness onConfirm={onConfirm} />);
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Owner asked by phone" } });
    fireEvent.click(confirm());
    await waitFor(() => expect(within(sheet()).getByText("Paystack refused the refund.")).toBeTruthy());

    fireEvent.click(within(sheet()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open again" }));
    expect((within(sheet()).getByLabelText("Why") as HTMLTextAreaElement).value).toBe("");
    expect(within(sheet()).queryByText("Paystack refused the refund.")).toBeNull();
  });

  it("asks for the name typed for what can't be undone, and for the details first", async () => {
    const onConfirm = vi.fn();
    const { rerender } = render(
      <Harness
        onConfirm={onConfirm}
        destructive
        typeToConfirm="Harbour Birds"
        confirmLabel="Delete the business"
        ready={false}
        notReadyReason="Choose a day first."
      />,
    );
    const go = () => fireEvent.click(confirm("Delete the business"));
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Owner asked in writing" } });
    go();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(within(sheet()).getByRole("tooltip", { hidden: true }).textContent).toBe("Type Harbour Birds first.");

    fireEvent.change(within(sheet()).getByLabelText(/to confirm/), { target: { value: "harbour birds" } });
    go();
    expect(within(sheet()).getByRole("tooltip", { hidden: true }).textContent).toBe("Choose a day first.");

    rerender(
      <Harness
        onConfirm={onConfirm}
        destructive
        typeToConfirm="Harbour Birds"
        confirmLabel="Delete the business"
        ready
      />,
    );
    go();
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("Owner asked in writing"));
  });

  it("needs no reason when told so, and submits from the keyboard", async () => {
    const onConfirm = vi.fn();
    render(
      <Harness onConfirm={onConfirm} reason={false} confirmLabel="Resume">
        <label>
          Note <input />
        </label>
      </Harness>,
    );
    expect(within(sheet()).queryByLabelText("Why")).toBeNull();
    fireEvent.submit(within(sheet()).getByLabelText("Note").closest("form")!);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(""));
  });
});
