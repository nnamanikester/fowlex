// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Part } from "./part";
import { ListCardSkeleton, StatCardSkeleton } from "./skeletons";

afterEach(cleanup);
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

/** A part waiting on its own data, as it lands in the browser. */
function Shows({ data }: { data: Promise<string> }) {
  return <p>{React.use(data)}</p>;
}

/** Draws a page, letting React suspend inside act as it does in the browser. */
async function draw(page: React.ReactNode) {
  let drawn!: ReturnType<typeof render>;
  await act(async () => {
    drawn = render(page);
  });
  return drawn;
}

function later<T>() {
  let settle!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

describe("a part", () => {
  it("shows what's ready while the slow part keeps its skeleton, then both", async () => {
    const quick = later<string>();
    const slow = later<string>();
    const { container } = await draw(
      <>
        <Part fallback={<StatCardSkeleton />}>
          <Shows data={quick.promise} />
        </Part>
        <Part fallback={<ListCardSkeleton />}>
          <Shows data={slow.promise} />
        </Part>
      </>,
    );
    expect(container.querySelectorAll("[aria-hidden]").length).toBeGreaterThan(0);

    await act(async () => quick.settle("Birds alive 4,200"));
    expect(await screen.findByText("Birds alive 4,200")).toBeTruthy();
    expect(screen.queryByText("Low stock: 2 items")).toBeNull();

    await act(async () => slow.settle("Low stock: 2 items"));
    expect(await screen.findByText("Low stock: 2 items")).toBeTruthy();
    expect(screen.getByText("Birds alive 4,200")).toBeTruthy();
  });

  it("that fails says so in its own place, and the rest of the page carries on", async () => {
    const quick = later<string>();
    const broken = later<string>();
    await draw(
      <>
        <Part fallback={<StatCardSkeleton />}>
          <Shows data={quick.promise} />
        </Part>
        <Part fallback={<ListCardSkeleton />} label="The money board">
          <Shows data={broken.promise} />
        </Part>
      </>,
    );
    await act(async () => {
      quick.settle("Birds alive 4,200");
      broken.fail(new Error("the database is away"));
    });
    expect((await screen.findByRole("alert")).textContent).toContain("The money board didn't load.");
    expect(await screen.findByText("Birds alive 4,200")).toBeTruthy();
  });

  it("can be tried again, and draws once it loads", async () => {
    let up = false;
    function Flaky() {
      if (!up) throw new Error("not this time");
      return <p>Loaded on the second try</p>;
    }
    await draw(
      <Part fallback={<ListCardSkeleton />}>
        <Flaky />
      </Part>,
    );
    expect(screen.getByRole("alert").textContent).toContain("This part didn't load.");
    up = true;
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(screen.getByText("Loaded on the second try")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so calmly when the phone is offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    function Broken(): React.ReactNode {
      throw new Error("offline");
    }
    await draw(
      <Part fallback={<ListCardSkeleton />} label="Low stock">
        <Broken />
      </Part>,
    );
    expect(screen.getByRole("alert").textContent).toContain("You're offline. Low stock loads once you're back online.");
  });
});
