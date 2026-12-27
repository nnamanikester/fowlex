import { afterEach, describe, expect, it, vi } from "vitest";

import { Part } from "./part";
import { ListCardSkeleton, StatCardSkeleton } from "./skeletons";
import { slowly, streamPage } from "@/test/stream";

/** Two parts, each awaiting its own loader, as a page's Server Components do. */
async function Birds() {
  return <p>{await slowly("Birds alive 4,200", 1)}</p>;
}
async function Money() {
  return <p>{await slowly("Made this month ₦1,250,000", 60)}</p>;
}
async function Broken(): Promise<React.ReactNode> {
  await slowly(null, 1);
  throw new Error("the database is away");
}

const page = (slow: React.ReactNode) => (
  <main>
    <h1>Overview</h1>
    <Part fallback={<StatCardSkeleton />}>
      <Birds />
    </Part>
    <Part fallback={<ListCardSkeleton />} label="The money board">
      {slow}
    </Part>
  </main>
);

describe("a page of parts, streamed", () => {
  it("sends the header and every part's skeleton first, the quick part next, the slow one last", async () => {
    const { pieces, when } = await streamPage(page(<Money />));
    expect(when("Overview")).toBe(0);
    expect(pieces[0]).not.toContain("Birds alive");
    expect(when("Birds alive 4,200")).toBeGreaterThan(0);
    expect(when("Made this month")).toBeGreaterThan(when("Birds alive 4,200"));
  });

  it("keeps a failing part's place (its note shows in the browser) and still sends the rest", async () => {
    const { html, errors } = await streamPage(page(<Broken />));
    expect(html).toContain("Birds alive 4,200");
    expect(html).toContain("Overview");
    expect(errors).toHaveLength(1);
  });
});

describe("a part held on purpose, to see it in a browser", () => {
  afterEach(() => vi.unstubAllEnvs());

  const quickPage = (
    <main>
      <Part fallback={<StatCardSkeleton />} label="Birds">
        <p>Birds alive 4,200</p>
      </Part>
      <Part fallback={<ListCardSkeleton />} label="Low stock">
        <p>2 running low</p>
      </Part>
    </main>
  );

  it("arrives late when named in FOWLEX_SLOW_PARTS", async () => {
    vi.stubEnv("FOWLEX_SLOW_PARTS", "low stock");
    vi.stubEnv("FOWLEX_SLOW_MS", "30");
    const { pieces, when } = await streamPage(quickPage);
    expect(pieces[0]).toContain("Birds alive 4,200");
    expect(when("2 running low")).toBeGreaterThan(0);
  });

  it("fails when named in FOWLEX_FAIL_PARTS", async () => {
    vi.stubEnv("FOWLEX_FAIL_PARTS", "Low stock");
    vi.stubEnv("FOWLEX_SLOW_MS", "1");
    const { html, errors } = await streamPage(quickPage);
    expect(html).not.toContain("2 running low");
    expect(String(errors[0])).toContain("Low stock failed on purpose");
  });

  it("never in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FOWLEX_FAIL_PARTS", "Low stock");
    const { html } = await streamPage(quickPage);
    expect(html).toContain("2 running low");
  });
});
