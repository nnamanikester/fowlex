"use client";

import type { View } from "./view-tabs";
import { useFeature } from "@/lib/workspace";

/**
 * The view a page shows: the one asked for, or the list when the business's plan doesn't include
 * analytics (the Analytics tab is then left out, and the list is the page).
 */
export function useAnalyticsView(view: View): View {
  return useFeature("analytics") ? view : "list";
}
