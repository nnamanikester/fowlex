import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { JOBS, jobBySlug } from "./jobs";
import { plansWith } from "./plan-cards";
import { isFeature } from "@/lib/plans/features";
import type { PublicPlan } from "@/lib/plans/service";

describe("the jobs fowlex.com shows", () => {
  it("each name catalog features, real screens, four points and what one action records", () => {
    expect(new Set(JOBS.map((j) => j.slug)).size).toBe(JOBS.length);
    for (const job of JOBS) {
      expect(job.features.length, job.slug).toBeGreaterThan(0);
      for (const f of job.features) expect(isFeature(f), `${job.slug}: ${f}`).toBe(true);
      for (const img of [job.screen, job.phone]) {
        expect(existsSync(`public${img.src}`), img.src).toBe(true);
        expect(img.alt.length, img.src).toBeGreaterThan(10);
      }
      expect(job.points).toHaveLength(4);
      expect(job.records.then.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("are found by their address", () => {
    expect(jobBySlug("hatchery")?.name).toBe("Hatchery");
    expect(jobBySlug("nope")).toBeNull();
  });
});

describe("which plans include a job", () => {
  const plan = (key: string, monthlyKobo: number, features: string[]) =>
    ({ key, name: key[0].toUpperCase() + key.slice(1), monthlyKobo, features }) as unknown as PublicPlan;
  const plans = [
    plan("pro", 12_000_000, ["broilers", "payroll", "hatchery"]),
    plan("starter", 2_500_000, ["broilers"]),
    plan("growth", 6_000_000, ["broilers", "payroll"]),
  ];

  it("names only the plans that have every feature the job needs, cheapest first", () => {
    expect(plansWith(plans, ["broilers"])).toBe("In every plan");
    expect(plansWith(plans, ["payroll"])).toBe("On Growth and Pro");
    expect(plansWith(plans, ["hatchery"])).toBe("On Pro");
    expect(plansWith([...plans, plan("max", 20_000_000, ["payroll", "hatchery"])], ["payroll"])).toBe(
      "On Growth, Pro and Max",
    );
    expect(plansWith(plans, ["payroll", "layers"])).toBeNull();
    expect(plansWith([], ["broilers"])).toBeNull();
  });
});
