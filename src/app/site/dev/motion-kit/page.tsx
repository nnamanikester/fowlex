import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { KitShowcase } from "@/components/site/ui-kit/showcase";
import { workbenchAllowed } from "@/lib/site/motion";

export const metadata: Metadata = { title: "Motion kit", robots: { index: false, follow: false } };

/** The vector UI and motion kit (remodel R1), every piece playing: development and previews only. */
export default function MotionKitPage() {
  return (
    <Suspense>
      <Kit />
    </Suspense>
  );
}

async function Kit() {
  await connection();
  if (!workbenchAllowed(process.env)) notFound();
  return (
    <section className="s-section">
      <div className="s-wrap">
        <h1 className="s-h2">Motion kit</h1>
        <p className="s-intro">
          Fowlex&apos;s screens as vector UI, each playing the moves the site is made of. Every piece shows its finished
          state first: with reduced motion or Lite mode nothing moves.
        </p>
        <KitShowcase />
      </div>
    </section>
  );
}
