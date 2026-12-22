"use client";

import type * as React from "react";

import { SceneSlot } from "@/components/site/scene/scene-slot";

const loadHero = () => import("./hero");

/** The hero's scene slot: the 3D story over the product shot (the poster, revealed again at its end). */
export function HeroSlot({ poster }: { poster: React.ReactNode }) {
  return <SceneSlot keepPoster className="s-home-shot" load={loadHero} poster={poster} />;
}
