import type * as React from "react";
import { renderToReadableStream } from "react-server-dom-webpack/server";

/**
 * Renders Server Components as Next does for one request (React's server build and its RSC
 * renderer), to the payload it would send. Only in `*.rsc.test.tsx`, the "server" test project,
 * where React's cache() is shared across the request's components as it is in the app.
 */
export async function renderRequest(tree: React.ReactNode): Promise<string> {
  return new Response(renderToReadableStream(tree, {})).text();
}
