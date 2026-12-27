"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";

/** Which rows show of how many, and the previous and next page. */
export function Pager({
  current,
  pageSize,
  total,
  pages,
  setPage,
}: {
  current: number;
  pageSize: number;
  total: number;
  pages: number;
  setPage: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-fg-muted">
      <span className="num" aria-live="polite">
        {current * pageSize + 1}–{Math.min((current + 1) * pageSize, total)} of {total}
      </span>
      <span className="flex gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setPage(current - 1)}
          disabled={current === 0}
          aria-label="Previous page"
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setPage(current + 1)}
          disabled={current >= pages - 1}
          aria-label="Next page"
        >
          <ChevronRight />
        </Button>
      </span>
    </div>
  );
}
