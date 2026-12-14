// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TeamManager } from "./team-manager";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const TEAM = {
  users: [
    {
      id: "u1",
      name: "Ada",
      email: "ada@greenacres.ng",
      role: "owner" as const,
      status: "active" as const,
      lastLoginAt: null,
      isYou: true,
    },
  ],
  invites: [],
};

afterEach(cleanup);

describe("the team", () => {
  it("says who can sign in to the business, in its own name", () => {
    render(
      <WorkspaceProvider
        me={{ id: "u1", name: "Ada", email: "ada@greenacres.ng", role: "owner" }}
        farmName="Green Acres"
        batches={[]}
      >
        <TeamManager team={TEAM} />
      </WorkspaceProvider>,
    );
    expect(screen.getByText("Everyone who can sign in to Green Acres.")).toBeTruthy();
    expect(screen.queryByText(/Fowlex Farms/)).toBeNull();
  });

  it("says it plainly when there's no name to give", () => {
    render(<TeamManager team={TEAM} />);
    expect(screen.getByText("Everyone who can sign in.")).toBeTruthy();
  });
});
