// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import FeaturesPage from "./page";
import { generateMetadata, generateStaticParams, Job } from "./[job]/page";
import { PlansWith } from "@/components/site/plans-with";
import { JOBS } from "@/lib/site/jobs";
import type { PublicPlan } from "@/lib/plans/service";

const data = vi.hoisted(() => ({ plans: [] as PublicPlan[] }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/site/pricing", () => ({ pricingPlans: async () => ({ ...data, vat: { vatOn: false, vatRate: 0 } }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

afterEach(cleanup);
const params = (job: string) => ({ params: Promise.resolve({ job }) }) as never;

/** A line of what each job's opening flow shows. */
const OPENS_ON: Record<string, string> = {
  broilers: "Sunrise Poultry",
  "stock-feed": "Golden Feeds delivered",
  "sales-invoices": "Sell now",
  "payments-wallet": "In the wallet",
  "staff-payroll": "December pay",
  reports: "Income and costs",
  layers: "Eggs today",
  hatchery: "Incubator 1",
};

describe("the features pages", () => {
  it("lists every job on one page, each leading to its own", () => {
    render(<FeaturesPage />);
    const links = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/features/"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(JOBS.map((j) => `/features/${j.slug}`));
  });

  it("gives each job its page: the headline, the real screens, what it does, what it records, and more", async () => {
    expect(generateStaticParams()).toEqual(JOBS.map((j) => ({ job: j.slug })));
    for (const job of JOBS) {
      render(await Job(params(job.slug)));
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(job.headline);
      // It opens on its job in Fowlex's own screens, drawn, finished before any script runs.
      const stage = document.querySelector(".ff-stage")!;
      expect(stage.textContent).toContain(OPENS_ON[job.slug]);
      expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(
        job.points.map((p) => p.title),
      );
      const chain = screen.getByRole("heading", { name: "Do it once. Fowlex records the rest." }).closest("section")!;
      expect(within(chain).getAllByRole("listitem")).toHaveLength(1 + job.records.then.length);
      const more = screen.getByRole("heading", { name: "More of what Fowlex does" }).closest("section")!;
      expect(
        within(more)
          .getAllByRole("link")
          .map((a) => a.getAttribute("href")),
      ).not.toContain(`/features/${job.slug}`);
      expect(await generateMetadata(params(job.slug))).toEqual({
        title: job.name,
        description: job.lede,
        alternates: { canonical: `/features/${job.slug}` },
      });
      cleanup();
    }
  });

  it("is the site's 404 for a job that isn't there", async () => {
    await expect(Job(params("nope"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(await generateMetadata(params("nope"))).toEqual({});
  });

  it("says which plans include the job, from the plans themselves", async () => {
    data.plans = [
      { key: "starter", name: "Starter", monthlyKobo: 1, features: ["broilers"] },
      { key: "growth", name: "Growth", monthlyKobo: 2, features: ["broilers", "payroll"] },
    ] as unknown as PublicPlan[];
    render(await PlansWith({ features: ["payroll"] }));
    expect(screen.getByText("On Growth")).toBeTruthy();
    data.plans = [];
    expect(await PlansWith({ features: ["payroll"] })).toBeNull();
  });
});
