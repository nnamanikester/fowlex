"use client";

// A day on the farm (9.12): beside the home page's four hours, the farm from dawn to night. The scene
// holds on each hour's place (the feeders at dawn, the store at noon, the pickup in the afternoon, the
// whole farm at night with its lamps on) while it's read, then moves on, the light changing with it.
// Loaded only at level 2 or more (SceneSlot).
import { ContactShadows, PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, HueSaturation, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as React from "react";
import {
  BackSide,
  Color,
  type DirectionalLight,
  type Fog,
  type HemisphereLight,
  type PerspectiveCamera as Camera,
  type PointLight,
  type ShaderMaterial,
} from "three";

import { Flock } from "@/components/site/look-dev/flock";
import { Lit, SKY_FRAGMENT, SKY_VERTEX, useAsset } from "@/components/site/look-dev/scene";
import { SceneCanvas } from "@/components/site/scene/scene-canvas";
import { useScrollProgress } from "@/components/site/scene/progress";
import { ASSETS } from "@/lib/3d/loaders";
import { LOOKS, sunDirection } from "@/lib/3d/look";
import { dayCamera, dayLook } from "@/lib/site/day-story";
import type { Level } from "@/lib/site/tier";

/** The section whose list of hours the day's scroll follows. */
export const DAY_ID = "day";

/** Where the farm's bulbs hang: down each house, and under the office's veranda. */
const LAMPS: [number, number, number][] = [
  ...[-12, 0, 12].flatMap((x) => [[x, 2.3, 0] as [number, number, number], [x, 2.3, -14] as [number, number, number]]),
  [-14, 2.5, 13.2],
];

export default function DayScene({ level }: { level: Level }) {
  // The list of hours: each moves the day on as it crosses the middle of the screen.
  const [list] = React.useState<React.RefObject<HTMLElement | null>>(() => ({
    current: typeof document === "undefined" ? null : document.querySelector<HTMLElement>(`#${DAY_ID} .s-day4`),
  }));
  // On a phone the scene sits over the top of the screen, so an hour is read below it.
  const [line] = React.useState<true | "70%">(() =>
    typeof window !== "undefined" && window.innerWidth < 1024 ? "70%" : true,
  );
  const progress = useScrollProgress(list, { centre: line });
  return (
    <SceneCanvas level={level} shadows flat>
      <World progress={progress} level={level} />
    </SceneCanvas>
  );
}

function World({ progress, level }: { progress: React.RefObject<number>; level: Level }) {
  const golden = LOOKS.golden;
  return (
    <>
      <LiveLight progress={progress} />
      <React.Suspense fallback={null}>
        <Lit url={ASSETS.farm} />
        <Birds count={level >= 3 ? 160 : 60} />
        <Lit url={ASSETS.pickup} position={[-21, 0, 5]} rotation={[0, -0.31, 0]} />
        <ContactShadows
          frames={1}
          position={[0, 0.09, 4]}
          scale={[96, 84]}
          resolution={1024}
          far={5}
          blur={2.2}
          opacity={0.6}
          color="#0e212a"
        />
      </React.Suspense>
      <Director progress={progress} />
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={0.8} intensity={0.4} radius={0.65} />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <HueSaturation saturation={golden.grade.saturation} />
        <Vignette offset={0.3} darkness={0.3} />
      </EffectComposer>
    </>
  );
}

function Birds({ count }: { count: number }) {
  const gltf = useAsset(ASSETS.birds);
  return <Flock gltf={gltf} count={count} />;
}

/** The sky, sun, fill, fog and lamps, all following the day's light each frame (nothing re-renders). */
function LiveLight({ progress }: { progress: React.RefObject<number> }) {
  const sunRef = React.useRef<DirectionalLight>(null);
  const fillRef = React.useRef<HemisphereLight>(null);
  const skyRef = React.useRef<ShaderMaterial>(null);
  const fogRef = React.useRef<Fog>(null);
  const lampRefs = React.useRef<(PointLight | null)[]>([]);
  const first = LOOKS.dawn;
  const sky = React.useMemo(
    () => ({
      top: { value: new Color(first.sky.top) },
      horizon: { value: new Color(first.sky.horizon) },
      haze: { value: new Color(first.fog.color) },
      sunColor: { value: new Color(first.sun.color) },
      sunDir: { value: sunDirection(first.sun.elevation, first.sun.azimuth) },
      glow: { value: 1 },
    }),
    [first],
  );
  const shown = React.useRef(-1);
  useFrame(() => {
    if (progress.current === shown.current) return;
    shown.current = progress.current;
    const look = dayLook(progress.current);
    const dir = sunDirection(look.sun.elevation, look.sun.azimuth);
    const u = skyRef.current?.uniforms;
    if (u) {
      u.top.value.set(look.sky.top);
      u.horizon.value.set(look.sky.horizon);
      u.haze.value.set(look.fog.color);
      u.sunColor.value.set(look.sun.color);
      u.sunDir.value = dir;
      u.glow.value = 1 - 0.75 * Math.min(1, look.lamps.intensity / LOOKS.night.lamps.intensity);
    }
    const fog = fogRef.current;
    if (fog) {
      fog.color.set(look.fog.color);
      fog.near = look.fog.near;
      fog.far = look.fog.far;
    }
    const sun = sunRef.current;
    if (sun) {
      sun.color.set(look.sun.color);
      sun.intensity = look.sun.intensity * look.exposure;
      sun.position.set(dir[0] * 120, dir[1] * 120, dir[2] * 120);
    }
    const fill = fillRef.current;
    if (fill) {
      fill.color.set(look.fill.sky);
      fill.groundColor.set(look.fill.ground);
      fill.intensity = look.fill.intensity * look.exposure;
    }
    for (const lamp of lampRefs.current) {
      if (!lamp) continue;
      lamp.color.set(look.lamps.color);
      lamp.intensity = look.lamps.intensity;
    }
  });
  return (
    <>
      <fog ref={fogRef} attach="fog" args={[first.fog.color, first.fog.near, first.fog.far]} />
      <mesh scale={400} renderOrder={-1}>
        <sphereGeometry args={[1, 48, 24]} />
        <shaderMaterial
          ref={skyRef}
          side={BackSide}
          depthWrite={false}
          fog={false}
          uniforms={sky}
          vertexShader={SKY_VERTEX}
          fragmentShader={SKY_FRAGMENT}
        />
      </mesh>
      <hemisphereLight ref={fillRef} args={[first.fill.sky, first.fill.ground, first.fill.intensity]} />
      <directionalLight
        ref={sunRef}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-bias={-0.0006}
        shadow-normalBias={0.09}
        shadow-camera-left={-70}
        shadow-camera-right={70}
        shadow-camera-top={70}
        shadow-camera-bottom={-70}
        shadow-camera-near={1}
        shadow-camera-far={300}
      />
      {LAMPS.map((at, i) => (
        <pointLight
          key={at.join()}
          ref={(l) => {
            lampRefs.current[i] = l;
          }}
          position={at}
          intensity={0}
          distance={14}
          decay={2}
        />
      ))}
    </>
  );
}

/** The camera along the day's path, and which hour is being read (for the page to mark it). */
function Director({ progress }: { progress: React.RefObject<number> }) {
  const camera = React.useRef<Camera>(null);
  const aspect = useThree((s) => s.size.width / s.size.height);
  useFrame(() => {
    const c = camera.current;
    if (!c) return;
    const view = dayCamera(progress.current, aspect);
    c.position.set(...view.position);
    if (Math.abs(c.fov - view.fov) > 0.01) {
      c.fov = view.fov;
      c.updateProjectionMatrix();
    }
    c.lookAt(...view.target);
  });
  return <PerspectiveCamera ref={camera} makeDefault near={0.1} far={900} />;
}
