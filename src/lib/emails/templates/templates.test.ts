import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import * as templates from "./index";

const DIR = join(process.cwd(), "src/lib/emails/templates");
const files = readdirSync(DIR).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
const emails = files.filter((f) => f !== "index.ts" && f !== "shared.ts");
const index = readFileSync(join(DIR, "index.ts"), "utf8");

describe("the email templates folder", () => {
  it("holds one email a file, named after it", () => {
    for (const file of emails) {
      const source = readFileSync(join(DIR, file), "utf8");
      const made = [...source.matchAll(/^export function (\w+)/gm)].map((m) => m[1]);
      expect(made, file).toHaveLength(1);
      expect(file).toBe(`${made[0].replace(/(?<!^)(?=[A-Z])/g, "-").toLowerCase()}.ts`);
    }
  });

  it("exports every email from the index, each one building an email", () => {
    for (const file of emails) expect(index, file).toContain(`export * from "./${file.replace(/\.ts$/, "")}";`);
    const built = Object.entries(templates).filter(([, v]) => typeof v === "function" && v.name !== "longDay");
    expect(built).toHaveLength(emails.length);
  });
});
