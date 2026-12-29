import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vitest/config";

/**
 * In the "server" project, a "use client" module is what Next's bundler makes of it for Server
 * Components: a reference per export, drawn by the browser, never run on the server. So a test can
 * render a whole page as Next does (src/test/server-render.ts).
 */
function clientReferences(): Plugin {
  return {
    name: "client-references",
    enforce: "post",
    transform(code, id) {
      if (!/^\s*(?:["']use strict["'];?\s*)?["']use client["']/.test(code)) return;
      const names = new Set<string>();
      for (const [, name] of code.matchAll(/^export (?:async )?(?:function\*?|const|let|var|class) ([\w$]+)/gm))
        names.add(name);
      for (const [, list] of code.matchAll(/^export \{([^}]*)\}/gm))
        for (const part of list.split(",")) {
          const name = part
            .trim()
            .split(/\s+as\s+/)
            .pop();
          if (name) names.add(name);
        }
      if (/^export default /m.test(code)) names.add("default");
      const ref = (name: string) =>
        `registerClientReference(function () { throw new Error("A client component ran on the server"); }, ${JSON.stringify(id)}, ${JSON.stringify(name)})`;
      return [
        `import { registerClientReference } from "react-server-dom-webpack/server";`,
        ...[...names].map((name) =>
          name === "default" ? `export default ${ref(name)};` : `export const ${name} = ${ref(name)};`,
        ),
      ].join("\n");
    },
  };
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    // "server-only" throws outside React Server Components; in tests every module is server-side.
    alias: { "server-only": new URL("./src/test/empty.ts", import.meta.url).pathname },
  },
  test: {
    // Most tests are pure logic (money, KPIs, forecasts). Component tests opt in to jsdom
    // with a `// @vitest-environment jsdom` comment at the top of the file.
    environment: "node",
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: "v8",
      // The floor covers logic. Components and screens have integration tests too (jsdom, Testing
      // Library), which run with the rest but aren't measured here yet.
      include: ["src/lib/**", "src/models/**", "src/app/api/**", "src/proxy.ts"],
      exclude: ["**/*.test.*", "**/fixtures/**"],
      reporter: ["text-summary", "text", "html", "json-summary"],
      // The floor, just under where it stands: new logic without tests fails CI.
      thresholds: { statements: 97, branches: 93, functions: 97, lines: 97 },
    },
    // Database tests start an in-memory MongoDB (the first run downloads it).
    testTimeout: 20_000,
    hookTimeout: 120_000,
    projects: [
      {
        extends: true,
        test: { name: "app", include: ["src/**/*.test.{ts,tsx}"], exclude: ["src/**/*.rsc.test.{ts,tsx}"] },
      },
      // Server Components rendered as Next renders them (React's server build, the RSC renderer):
      // what a page streams, and React's cache() shared across a request's parts. `*.rsc.test.tsx`.
      {
        extends: true,
        plugins: [clientReferences()],
        resolve: {
          conditions: ["react-server"],
          // What Next's bundler gives Server Components in place of the browser's modules.
          alias: [
            { find: /^next\/navigation$/, replacement: "next/dist/client/components/navigation.react-server.js" },
            { find: /^lucide-react$/, replacement: "lucide-react/dist/esm/lucide-react.mjs" },
            { find: /^next\/link$/, replacement: new URL("./src/test/rsc/link.tsx", import.meta.url).pathname },
            {
              find: /^react-server-dom-webpack\/server$/,
              replacement: "next/dist/compiled/react-server-dom-webpack/server.edge.js",
            },
          ],
        },
        ssr: { resolve: { conditions: ["react-server"], externalConditions: ["react-server"] } },
        test: {
          name: "server",
          include: ["src/**/*.rsc.test.{ts,tsx}"],
          setupFiles: ["src/test/rsc/setup.ts"],
          server: { deps: { inline: [/next[\\/]dist[\\/]compiled/, /lucide-react/] } },
        },
      },
    ],
  },
});
