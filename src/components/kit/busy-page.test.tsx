// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BusyPage } from "./busy-page";

afterEach(cleanup);

describe("BusyPage", () => {
  it("says calmly that the page is resting, and when to come back", () => {
    render(<BusyPage retryAfter={240} />);
    expect(screen.getByRole("heading", { name: "This page was opened a lot just now" })).toBeTruthy();
    expect(screen.getByText(/it rests for a little while\. Try again in 4 minutes\./)).toBeTruthy();
  });
});
