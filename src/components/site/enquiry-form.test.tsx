// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EnquiryForm } from "./enquiry-form";

const enquire = vi.hoisted(() => vi.fn());
vi.mock("@/app/site/contact/actions", () => ({ enquire }));

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

const send = async () => {
  await act(async () => {
    fireEvent.submit(screen.getByRole("button", { name: "Send" }).closest("form")!);
  });
};

describe("the contact form", () => {
  it("asks what they'd like, who they are and their farm, and sends it with the visit's tags", async () => {
    sessionStorage.setItem("fowlex.source", '{"utm_source":"whatsapp"}');
    enquire.mockResolvedValueOnce({ status: "sent", name: "Ada" });
    render(<EnquiryForm />);
    expect((screen.getByLabelText(/A free walkthrough/) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText(/A question/));
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ada Obi" } });
    fireEvent.change(screen.getByLabelText("Phone or WhatsApp"), { target: { value: "0803 123 4567" } });
    fireEvent.change(screen.getByLabelText("Your farm"), { target: { value: "1,000 to 5,000" } });
    await send();
    await waitFor(() => expect(enquire).toHaveBeenCalled());
    const data = enquire.mock.calls[0][1] as FormData;
    expect(Object.fromEntries(data)).toMatchObject({
      want: "question",
      name: "Ada Obi",
      phone: "0803 123 4567",
      farm: "1,000 to 5,000",
      source: '{"utm_source":"whatsapp"}',
    });
    // The thank-you, and what happens next.
    expect(await screen.findByText("Thank you, Ada. We have it.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("the same working day");
  });

  it("answers each field with a tick once it holds a good answer", () => {
    render(<EnquiryForm />);
    const field = (label: RegExp) => screen.getByLabelText(label).closest(".s-field")!;
    fireEvent.input(screen.getByLabelText(/^Your name/), { target: { value: "Ada Obi" } });
    expect(field(/^Your name/).hasAttribute("data-ok")).toBe(true);
    fireEvent.input(screen.getByLabelText(/^Email/), { target: { value: "not an email" } });
    expect(field(/^Email/).hasAttribute("data-ok")).toBe(false);
    fireEvent.input(screen.getByLabelText(/^Email/), { target: { value: "ada@farm.ng" } });
    expect(field(/^Email/).hasAttribute("data-ok")).toBe(true);
    fireEvent.input(screen.getByLabelText(/^Your name/), { target: { value: "  " } });
    expect(field(/^Your name/).hasAttribute("data-ok")).toBe(false);
  });

  it("shows what's wrong beside each field, and when to wait", async () => {
    enquire.mockResolvedValueOnce({
      status: "invalid",
      errors: { phone: "Enter a phone number we can call or WhatsApp." },
    });
    render(<EnquiryForm />);
    await send();
    const phone = screen.getByLabelText(/^Phone or WhatsApp/);
    await waitFor(() => expect(phone.getAttribute("aria-invalid")).toBe("true"));
    expect(document.getElementById(phone.getAttribute("aria-describedby")!)!.textContent).toBe(
      "Enter a phone number we can call or WhatsApp.",
    );
    enquire.mockResolvedValueOnce({ status: "busy", message: "You've sent us a few messages already." });
    await send();
    expect((await screen.findByRole("alert")).textContent).toBe("You've sent us a few messages already.");
  });

  it("still sends when the browser keeps nothing for the visit", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    enquire.mockResolvedValueOnce({ status: "sent", name: "" });
    render(<EnquiryForm />);
    await send();
    expect(await screen.findByText("Thank you. We have it.")).toBeTruthy();
  });
});
