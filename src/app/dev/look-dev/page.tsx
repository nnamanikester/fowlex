import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { LookDev } from "@/components/site/look-dev/look-dev";
import { lookDevAllowed, moodOf } from "@/lib/3d/look";
import { clipOf } from "@/lib/3d/flock";
import { shotOf } from "@/lib/3d/shots";

export const metadata: Metadata = { title: "Look dev", robots: { index: false, follow: false } };

/** The 3D look-dev workbench (9.9b): never in production. ?mood=dawn|noon|golden|night&shot=hero|inside|yard|birds&flock=60&clip=Idle|Peck|Walk|Flap&angle=deg&t=s&p=0..1&chrome=0 */
export default function LookDevPage({ searchParams }: PageProps<"/dev/look-dev">) {
  return (
    <Suspense>
      <Workbench searchParams={searchParams} />
    </Suspense>
  );
}

async function Workbench({ searchParams }: Pick<PageProps<"/dev/look-dev">, "searchParams">) {
  await connection();
  if (!lookDevAllowed(process.env)) notFound();
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const flock = Math.min(Math.max(Number(one(q.flock) ?? 60) || 0, 0), 400);
  const num = (v: string | undefined) => (v === undefined || Number.isNaN(Number(v)) ? undefined : Number(v));
  return (
    <LookDev
      mood={moodOf(one(q.mood))}
      shot={shotOf(one(q.shot))}
      flock={flock}
      stage={{ clip: clipOf(one(q.clip)), angle: num(one(q.angle)), time: num(one(q.t)), progress: num(one(q.p)) }}
      chrome={one(q.chrome) !== "0"}
    />
  );
}
