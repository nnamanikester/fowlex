import { describe, expect, it } from "vitest";

import { leavesDatabaseAlone } from "./deploy";

describe("which deploys change the database", () => {
  it("lets dev, main, production and local runs change it", () => {
    expect(leavesDatabaseAlone({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "dev" })).toBeNull();
    expect(leavesDatabaseAlone({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "main" })).toBeNull();
    expect(leavesDatabaseAlone({ VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" })).toBeNull();
    expect(leavesDatabaseAlone({})).toBeNull();
  });

  it("leaves it alone for a pull request's preview, which shares dev's database", () => {
    expect(leavesDatabaseAlone({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "feat/platform-levels" })).toBe(
      "This is a preview of feat/platform-levels: the shared database changes when it reaches dev.",
    );
    expect(leavesDatabaseAlone({ VERCEL_ENV: "preview" })).toMatch(/a pull request/);
  });
});
