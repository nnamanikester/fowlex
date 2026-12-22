// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CompareFocus } from "./compare-focus";
import { buildStory } from "./story-rail";
import { buildWithdraw, WITHDRAW_STEPS, WithdrawSteps } from "./withdraw-steps";

afterEach(cleanup);

function timeline() {
  const calls: { target: unknown; vars: Record<string, unknown>; at: number }[] = [];
  const tl = { from: vi.fn((target, vars, at) => (calls.push({ target, vars, at }), tl)) };
  return { tl: tl as unknown as gsap.core.Timeline, calls };
}

describe("the compare table", () => {
  it("highlights the plan pointed at, and lets it go", () => {
    render(
      <CompareFocus>
        <table>
          <tbody>
            <tr>
              <th>Farms</th>
              <td>1</td>
              <td data-changed>2</td>
            </tr>
          </tbody>
        </table>
      </CompareFocus>,
    );
    const table = screen.getByRole("table");
    fireEvent.pointerOver(screen.getByText("2"));
    expect(table.dataset.col).toBe("2");
    fireEvent.pointerOver(screen.getByText("Farms"));
    expect(table.dataset.col).toBeUndefined();
    fireEvent.pointerOver(screen.getByText("1"));
    fireEvent.pointerLeave(table.parentElement!);
    expect(table.dataset.col).toBeUndefined();
  });
});

describe("the About story", () => {
  it("draws the rail over the whole story and brings each paragraph up in turn", () => {
    const { tl, calls } = timeline();
    const root = document.createElement("div");
    root.innerHTML = '<span data-rail></span><div class="s-story-text"><p>a</p><p>b</p><p>c</p></div>';
    buildStory(tl, root);
    expect(calls[0]).toMatchObject({ at: 0, vars: { scaleY: 0, duration: 3 } });
    expect(calls.slice(1).map((c) => c.at)).toEqual([0, 1, 2]);
  });
});

describe("the withdrawal locks", () => {
  it("lists every lock in order, ticked, before any script", () => {
    render(<WithdrawSteps />);
    const list = screen.getByRole("list", { name: "What every withdrawal passes, in order" });
    expect([...list.querySelectorAll("b")].map((b) => b.textContent)).toEqual(WITHDRAW_STEPS.map((s) => s.title));
    expect(list.querySelectorAll("[data-tick-mark]")).toHaveLength(WITHDRAW_STEPS.length);
  });

  it("draws the line and ticks each lock as it's reached", () => {
    const { tl, calls } = timeline();
    const root = document.createElement("ol");
    root.innerHTML = `<span data-line></span>${WITHDRAW_STEPS.map(() => "<li data-step><span data-tick-mark></span></li>").join("")}`;
    buildWithdraw(tl, root);
    const steps = calls.filter((c) => (c.target as Element).matches?.("[data-step]")).map((c) => c.at);
    expect(steps).toEqual(WITHDRAW_STEPS.map((_, i) => i * 0.35));
  });
});
