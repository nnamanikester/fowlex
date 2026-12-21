"use client";

import { ErrorScreen } from "./error-screen";

/**
 * A page outside the dashboard that failed to load (sign in, the portal, the order page): each of
 * the app's sections uses it as its `error.tsx`. The marketing site has its own, lighter one.
 */
export function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4">
      <ErrorScreen error={error} retry={retry} />
    </main>
  );
}
