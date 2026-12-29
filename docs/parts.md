# Parts: each part of a page loads on its own

A page used to wait for every number on it before it showed anything: one slow list kept the whole
screen grey, and one failure blanked it. Now a page is made of **parts** (a card, a list, a chart,
a tab), and each part fetches what it needs, appears as soon as it's ready while the others still
show their outline, and, if it fails, says so calmly in its own place while the rest of the page
carries on. Because each part brings its own data, the same card can sit on any page.

## The rule: a part owns its data

- **The page lays parts out.** A `page.tsx` awaits only who is asking and what they asked for: the
  session (`requireUser`), the farm in view (`pageFarm`, `farmsInView`, `recordFarm`, …), the
  address (`params`, `searchParams`) and today (`requestToday`). It passes parts ids and the
  period, never data. `src/app/pages.test.ts` reads every page and fails when one awaits anything
  else, unless it's listed there with its reason (a redirect that needs the record, `notFound` for
  a missing record, a page that is its one record, sign-in's one step a screen).
- **A server part** (a card, a list, a chart) is an async Server Component in its own file, usually
  in the page's `_components/` (or `_parts/`), that awaits its own loader and draws. The page wraps
  it in `<Part>`:

  ```tsx
  <Part fallback={<ListCardSkeleton rows={3} />} label="Low stock">
    <LowStockPart farmIds={farmIds} />
  </Part>
  ```

  A part that shows only when there's something to say (alerts, chicks to pick up, low stock)
  waits with `fallback={null}`, so nothing flashes and vanishes; the rest keep their shape.
  The drawing itself stays a plain component that takes data (`LowStockCard items={…}`), so its
  tests render it alone with its own data, and Phase 18 can draw it from a phone's snapshot.

- **An interactive part** (filters, paging, a sheet's choices, anything that reloads without
  leaving the page) is a client component with a React Query hook against the existing API
  (`src/lib/queries/`). It shows its skeleton while pending and `PartFailed` on error.

## The kit

- `<Part fallback label className>` (`src/components/kit/part.tsx`): Suspense with the part's
  skeleton, inside its own error boundary (`PartError`, Next's `catchError`). A failure shows
  "Low stock didn't load." with **Try again** (refreshes the page's data, then draws the part
  again); offline it says the part loads once they're back online. Next's redirects and not-found
  pass through to the page.
- Skeletons the shape of what replaces them, so nothing jumps (`src/components/kit/skeletons.tsx`):
  `StatCardSkeleton`, `ListCardSkeleton`, `TableSkeleton`, `ChartSkeleton`,
  `DetailHeaderSkeleton`, `TabsSkeleton`, and the one `PageSkeleton` (with `DetailSkeleton` for
  a record's whole page). `require-permission.tsx` re-exports the kit's `PageSkeleton`.

## Loaders: shared, never fetched twice

Every loader in `src/lib/page-data.ts` is wrapped in React's `cache()`: two parts asking for the
same farm's batches in one request read the database once, in development and production alike;
production keeps its private cache (`'use cache: private'`) on top. The session, the farm in view,
entitlements and `requestToday()` are shared the same way. A part that needs something another part
also reads goes through a loader here rather than calling the service directly.

## Data a form needs beside it: `useLater`

A form that must be usable at once (the daily log) can't wait inside a Suspense boundary for what it
shows beside its answers. Its server part awaits only what the form needs to save (the batches) and
passes the rest as promises; the form reads them with `useLater(promise, empty)` or
`useLaterState(promise)` (`src/lib/use-later.ts`: waiting, landed or failed), filling in as each
lands. The same pattern draws an item's history, the advances people owe and the help guides.

## Client data: `src/lib/queries/`

- `usePart(part, path, { args, enabled })`: one part's data from a GET, kept under
  `["part", businessId, farmId | "all", part, ...args]` (`partKey`), so switching business or farm
  never shows another's numbers. Each area adds one hook per API read beside it
  (`src/lib/queries/<area>.ts`).
- `useRefreshParts()(...parts)`: after a change, refreshes the page's server parts
  (`router.refresh()`) and clears the client parts it touched, wherever they show.
- The console (`src/lib/queries/admin`): `useConsolePart(part, path)` and `useRefreshConsole()`,
  kept under `["console", part, path]`. Each section of a console screen reads its own request and
  shows its own skeleton and `PartFailed`. `src/app/admin/console-reads.test.ts` lists the screens
  that still fetch in a useEffect; the list only shrinks.

## Tests

- A part's drawing: its own component test, rendered alone with its own data.
- Streaming: `streamPage()` (`src/test/stream.ts`) renders a page as it streams and says which
  piece each text arrived in, so a test can slow one loader (`slowly()`) and check the header and
  the quick parts came first.
- Sharing: `*.rsc.test.tsx` files run in the "server" Vitest project (React's server build and
  the RSC renderer, `renderRequest()` in `src/test/server-render.ts`), where `cache()` is shared
  across a request's components as in the app: "use client" modules become client references and
  AsyncLocalStorage carries the request across awaits, as in Next. `page-reads.rsc.test.tsx`
  renders the busiest pages and fails when a loader runs twice for the same arguments.
- React's server renderer holds quick boundaries nested inside an outer `<Suspense>` and reveals
  them together, so a streaming test can't always see the order parts arrive in. There, check that
  each part is its own boundary (`<!--$` markers) and that one failing leaves the rest.
- Speed: `src/lib/load.test.ts` times each part's own loader with 200 businesses (`yarn load`).
- In a real browser, slow a loader on purpose in a throwaway `e2e/checks/` script (route
  interception) to see the skeletons, and make one fail to see its note.
