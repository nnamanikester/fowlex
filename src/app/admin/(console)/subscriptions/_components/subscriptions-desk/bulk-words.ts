"use client";

import type { DeskRow } from "@/lib/billing/desk";

export const onTrial = (r: DeskRow) => r.status === "trialing";
export const renews = (r: DeskRow) => r.status === "active";
export const isAre = (n: number) => (n === 1 ? "is" : "are");
