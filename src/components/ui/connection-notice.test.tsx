// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConnectionNotice, OFFLINE_WORDS } from "./connection-notice";

const toast = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the offline notice", () => {
  it("says what's added is kept on the phone, and only money, codes and bank accounts wait", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<ConnectionNotice />);
    expect(toast.warning).toHaveBeenCalledWith(
      "You're offline",
      expect.objectContaining({ description: OFFLINE_WORDS }),
    );
    expect(OFFLINE_WORDS).toBe(
      "What you add is kept on this phone and sent when the signal is back. Payments, codes and bank accounts wait for a signal.",
    );
    expect(OFFLINE_WORDS).not.toMatch(/won't save/);
    act(() => void window.dispatchEvent(new Event("online")));
    expect(toast.success).toHaveBeenCalledWith("Back online", expect.objectContaining({ id: "connection" }));
  });
});
