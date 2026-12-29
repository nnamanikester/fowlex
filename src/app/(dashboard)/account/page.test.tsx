import { describe, expect, it, vi } from "vitest";

import AccountPage from "./page";
import { slowly, streamPage } from "@/test/stream";

const user = vi.hoisted(() => ({
  current: { accountId: "a1", role: "owner", name: "Ada" } as Record<string, unknown>,
}));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user.current }));
vi.mock("@/lib/auth/account", () => ({ profileOf: async () => ({ name: "Ada", email: "ada@farm.ng" }) }));
vi.mock("@/lib/notify/send", () => ({ choicesOf: async () => [] }));
const security = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/self", () => ({ securityOf: security }));
// Each panel's drawing has its own tests; here, only what shows when.
vi.mock("@/components/account/my-account", () => ({
  ProfilePanel: ({ profile }: { profile: { name: string } }) => <p>{`Profile of ${profile.name}`}</p>,
  EmailPanel: () => <p>Email</p>,
  PasswordPanel: () => <p>Password</p>,
}));
vi.mock("@/components/notify/notifications-panel", () => ({ NotificationsPanel: () => <p>Notifications</p> }));
vi.mock("@/components/two-step/security-view", () => ({ SecurityView: () => <p>Devices</p> }));

describe("My account, part by part (17.10)", () => {
  it("shows the profile while slow devices keep their skeleton", async () => {
    security.mockImplementation(() => slowly({}, 80));
    const { when } = await streamPage(<AccountPage />);
    expect(when("Devices")).toBeGreaterThan(0);
    for (const part of ["My account", "Profile of Ada", "Password", "Notifications"])
      expect(when(part), part).toBeLessThan(when("Devices"));
  });

  it("isn't shown on a support visit", async () => {
    user.current = { ...user.current, visit: { byName: "Sade" } };
    const { html } = await streamPage(<AccountPage />);
    expect(html.replace(/<!-- -->/g, "")).toContain("Only Ada can see and change their account.");
  });
});
