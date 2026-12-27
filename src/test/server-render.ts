import type * as React from "react";
import { renderToReadableStream } from "react-server-dom-webpack/server";

/**
 * Renders Server Components as Next does for one request (React's server build and its RSC
 * renderer), to the payload it would send; client components go as references (the "server"
 * project's client-references plugin), as Next sends them. Errors in parts are kept in the payload. Only in `*.rsc.test.tsx`, the "server" test project,
 * where React's cache() is shared across the request's components as it is in the app.
 */
export async function renderRequest(tree: React.ReactNode): Promise<string> {
  return new Response(renderToReadableStream(tree, CLIENT_MANIFEST, { onError: () => undefined })).text();
}

/** Every client component is its own chunk-less module here: the browser's side is never drawn. */
const CLIENT_MANIFEST = new Proxy(
  {},
  {
    get: (_, key) => {
      const [id, name = "*"] = String(key).split("#");
      return { id, chunks: [], name };
    },
  },
);
