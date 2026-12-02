import { describe, expect, it, vi } from "vitest";

import { currentActor, runAs, setActor, withAuditContext } from "./context";

describe("audit context", () => {
  it("has no actor outside a context, and setActor does nothing there", () => {
    setActor({ id: "u1", name: "Ada" });
    expect(currentActor()).toBeNull();
  });

  it("lets the guard fill in the actor for the rest of the request", async () => {
    const seen = await withAuditContext(async () => {
      expect(currentActor()).toBeNull();
      setActor({ id: "u1", name: "Ada" });
      await Promise.resolve();
      return currentActor();
    });
    expect(seen).toEqual({ id: "u1", name: "Ada" });
  });

  it("runs work as a given actor, with requests kept apart", async () => {
    const [a, b] = await Promise.all([
      runAs({ id: "a", name: "A" }, async () => {
        await new Promise((r) => setTimeout(r, 5));
        return currentActor()?.id;
      }),
      runAs({ id: "b", name: "B" }, async () => currentActor()?.id),
    ]);
    expect([a, b]).toEqual(["a", "b"]);
  });

  it("is one context however many times the build bundles this file", async () => {
    // A production build can load this module twice: the route's copy and the models' copy.
    vi.resetModules();
    const routeCopy = await import("./context");
    vi.resetModules();
    const modelCopy = await import("./context");
    expect(routeCopy).not.toBe(modelCopy);
    const seen = await routeCopy.withAuditContext(async () => {
      routeCopy.setActor({ id: "u1", name: "Musa Manager" });
      return { actor: modelCopy.currentActor(), op: modelCopy.currentOp() === routeCopy.currentOp() };
    });
    expect(seen).toEqual({ actor: { id: "u1", name: "Musa Manager" }, op: true });
  });
});
