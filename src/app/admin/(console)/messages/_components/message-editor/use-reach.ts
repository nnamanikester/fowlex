"use client";

import * as React from "react";

import { authRequest } from "@/lib/auth/client";

import { bodyOf, type Draft } from "./helpers";

/** Who a draft reaches, counted a moment after the choice settles. */
export function useReach(draft: Draft) {
  const [reach, setReach] = React.useState<{ businesses: number; people: number } | null>(null);
  const audienceKey = JSON.stringify(bodyOf(draft).audience);
  React.useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      authRequest<{ businesses: number; people: number }>(
        "/api/announcements/audience",
        "POST",
        JSON.parse(audienceKey),
      )
        .then((r) => live && setReach(r))
        .catch(() => live && setReach(null));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [audienceKey]);
  return reach;
}
