import { describe, expect, it, vi } from "vitest";

import { enquire } from "./actions";
import { RateLimited } from "@/lib/rate-limit";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/lib/site/enquiries", () => ({ saveEnquiry: save }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": "1.2.3.4" }) }));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
};

describe("sending the contact form", () => {
  it("passes the answers, the visit's tags and the address on, and thanks them by first name", async () => {
    save.mockResolvedValueOnce({ ok: true });
    expect(
      await enquire({ status: "idle" }, form({ name: " Ada Obi ", phone: "0803", source: '{"utm_source":"x"}' })),
    ).toEqual({ status: "sent", name: "Ada" });
    expect(save).toHaveBeenCalledWith(
      { name: " Ada Obi ", phone: "0803", source: { utm_source: "x" } },
      { ip: "1.2.3.4" },
    );
  });

  it("shows what's wrong, field by field, and reads unreadable tags as none", async () => {
    save.mockResolvedValueOnce({ ok: false, errors: { phone: "Enter a phone number." } });
    expect(await enquire({ status: "idle" }, form({ source: "{not json" }))).toEqual({
      status: "invalid",
      errors: { phone: "Enter a phone number." },
    });
    expect(save.mock.calls.at(-1)![0].source).toBeNull();
  });

  it("says to wait when there have been too many from here, and lets anything else fail", async () => {
    save.mockRejectedValueOnce(new RateLimited("You've sent us a few messages already.", 60));
    expect(await enquire({ status: "idle" }, form({}))).toEqual({
      status: "busy",
      message: "You've sent us a few messages already.",
    });
    save.mockRejectedValueOnce(new Error("down"));
    await expect(enquire({ status: "idle" }, form({}))).rejects.toThrow("down");
  });
});
