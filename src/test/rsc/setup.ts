import { AsyncLocalStorage } from "node:async_hooks";

// Next's server gives React the request through AsyncLocalStorage, so cache() holds across awaits
// in a request; the "server" test project gives it the same (vitest.config.mts).
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;
