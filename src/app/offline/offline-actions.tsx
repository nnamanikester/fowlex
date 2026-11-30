"use client";

import { Button } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-classes";

/** Back to what works offline, or try again once there's signal. */
export function OfflineActions() {
  return (
    <div className="flex flex-wrap justify-center gap-2 pt-2">
      {/* A full page load, not the app's own navigation: with no signal, the phone's copy opens. */}
      <a href="/log" className={buttonClasses({})}>
        Open the daily log
      </a>
      <Button variant="secondary" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </div>
  );
}
