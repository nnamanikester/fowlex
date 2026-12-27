"use client";

import * as React from "react";

import { type AuthError, authRequest } from "@/lib/auth/client";

import { type State } from "./helpers";

/** The page's state from /api/operations, loaded again on `reload()`. */
export function useOperations(query = "") {
  const [state, setState] = React.useState<State | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    authRequest<State>(`/api/operations${query ? `?${query}` : ""}`, "GET")
      .then((s) => {
        if (!live) return;
        setState(s);
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [query, turn]);
  return { state, failure, reload: () => setTurn((t) => t + 1) };
}
