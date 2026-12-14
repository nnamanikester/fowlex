// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useAnalyticsView } from "./use-analytics-view";
import { type View, ViewTabs } from "./view-tabs";
import { CORE_FEATURES, type FeatureKey } from "@/lib/plans/features";
import { WorkspaceProvider } from "@/lib/workspace";

afterEach(cleanup);

/** A page's two views, as a board shows them. */
function Board({ view }: { view: View }) {
  const shown = useAnalyticsView(view);
  return (
    <>
      <ViewTabs view={shown} listLabel="Invoices" path="/invoices" />
      <p>{shown === "analytics" ? "Charts" : "The list"}</p>
    </>
  );
}

const renderWith = (features?: FeatureKey[]) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      batches={[]}
      features={features}
    >
      <Board view="analytics" />
    </WorkspaceProvider>,
  );

describe("a page's analytics", () => {
  it("come first when the plan includes them", () => {
    renderWith();
    expect(screen.getByRole("navigation", { name: "Views" })).toBeTruthy();
    expect(screen.getByText("Charts")).toBeTruthy();
  });

  it("leave the page to its list, with no tabs, when the plan doesn't include them", () => {
    renderWith(CORE_FEATURES);
    expect(screen.queryByRole("navigation", { name: "Views" })).toBeNull();
    expect(screen.getByText("The list")).toBeTruthy();
  });
});
