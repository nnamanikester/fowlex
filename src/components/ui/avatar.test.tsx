// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Avatar } from "./avatar";

afterEach(cleanup);

describe("Avatar", () => {
  it("shows initials, or the person's photo, and the initials again if the photo doesn't load", () => {
    const { container, rerender } = render(<Avatar name="Ada Obi" />);
    expect(screen.getByText("AO")).toBeTruthy();
    rerender(<Avatar name="Ada Obi" src="/api/users/u1/photo?v=1" />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/api/users/u1/photo?v=1");
    expect(screen.queryByText("AO")).toBeNull();
    fireEvent.error(img);
    expect(screen.getByText("AO")).toBeTruthy();
  });
});
