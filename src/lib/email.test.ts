import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_FROM, outbox, sendEmail } from "./email";

const email = { to: "ada@fowlex.com", subject: "Hello", text: "Body" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("sendEmail", () => {
  it("keeps the email in the outbox without a Resend key", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    await sendEmail(email);
    expect(outbox().at(-1)).toMatchObject(email);
  });

  it("sends through Resend with the key", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "Fowlex <hi@fowlex.com>");
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const before = outbox().length;
    await sendEmail(email);
    expect(outbox().length).toBe(before);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers).toMatchObject({ Authorization: "Bearer re_test" });
    expect(JSON.parse(init.body as string)).toMatchObject({ from: "Fowlex <hi@fowlex.com>", to: ["ada@fowlex.com"] });
    expect(JSON.parse(init.body as string).attachments).toBeUndefined();
    expect(JSON.parse(init.body as string).reply_to).toBeUndefined();
    await sendEmail({
      ...email,
      replyTo: "farm@x.ng",
      attachments: [{ filename: "Payslip.pdf", content: "JVBERi0=" }],
    });
    const [, withFile] = fetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(JSON.parse(withFile.body as string).attachments).toEqual([{ filename: "Payslip.pdf", content: "JVBERi0=" }]);
    // Replies reach the farm.
    expect(JSON.parse(withFile.body as string).reply_to).toBe("farm@x.ng");
  });

  it("comes from an address people can answer, and replies always reach someone", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "");
    vi.stubEnv("EMAIL_REPLY_TO", "hello@fowlex.com");
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const body = (i: number) => JSON.parse((fetch.mock.calls[i] as unknown as [string, RequestInit])[1].body as string);
    // No EMAIL_FROM: a real address, never a no-reply one.
    await sendEmail(email);
    expect(body(0).from).toBe(DEFAULT_FROM);
    expect(DEFAULT_FROM).not.toMatch(/no-?reply/i);
    // The farm without an email of its own: replies go to EMAIL_REPLY_TO.
    expect(body(0).reply_to).toBe("hello@fowlex.com");
    // The farm's own address wins.
    await sendEmail({ ...email, replyTo: "farm@x.ng" });
    expect(body(1).reply_to).toBe("farm@x.ng");
  });

  it("fails loudly when Resend refuses", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("domain not verified", { status: 403 })),
    );
    await expect(sendEmail(email)).rejects.toThrow("Resend refused the email (403): domain not verified");
  });
});
