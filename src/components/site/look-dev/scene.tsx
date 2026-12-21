"use client";

// The look-dev scene (9.9b): the kits on the real web stack (R3F, drei, meshopt, KTX2) under the
// look recipe (src/lib/3d/look.ts). A workbench for approving the look; the scroll scenes take
// their lighting and loaders from the same modules.
import { PerspectiveCamera, SoftShadows, useAnimations, useGLTF } from "@react-three/drei";
import { Canvas, type ThreeElements, useFrame, useThree } from "@react-three/fiber";
import {
  Bloom,
  BrightnessContrast,
  EffectComposer,
  HueSaturation,
  SMAA,
  ToneMapping,
  Vignette,
} from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { Suspense, useEffect, useMemo, useRef } from "react";
import { type AnimationClip, BackSide, Color, MathUtils, type Object3D } from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import { clipFor, type FlockBird, layFlock, startClip } from "@/lib/3d/flock";
import { ASSETS, configureLoader } from "@/lib/3d/loaders";
import { type Look, LOOKS, type Mood, sunDirection } from "@/lib/3d/look";
import { lightScene } from "@/lib/3d/materials";

/** Where the camera stands for each shot (glTF space: +y up; Blender's (x, y, z) is (x, z, −y)). */
export const SHOTS = {
  hero: { position: [22, 5.5, 19], target: [-6, 1.2, -3], fov: 40 },
  inside: { position: [16.2, 1.4, 2], target: [-6, 0.6, -1], fov: 62 },
} as const;
export type Shot = keyof typeof SHOTS;

function useAsset(url: string) {
  const gl = useThree((s) => s.gl);
  return useGLTF(url, false, true, (loader) => configureLoader(loader, gl));
}

/** A loaded GLB, lit by the recipe (its bake kept as occlusion). */
function Lit({ url, ...props }: { url: string } & Omit<ThreeElements["primitive"], "object">) {
  const { scene } = useAsset(url);
  const lit = useMemo(() => {
    const copy = scene.clone(true);
    lightScene(copy);
    return copy;
  }, [scene]);
  return <primitive object={lit} {...props} />;
}

/** A flock of broilers inside house A, each on its own clip and time, so none move together. */
function Flock({ count }: { count: number }) {
  const { scene, animations } = useAsset(ASSETS.birds);
  const birds = useMemo(() => {
    const source = scene.getObjectByName("BroilerRig")!;
    return layFlock(count).map((spot) => {
      const bird = cloneSkinned(source);
      lightScene(bird);
      bird.position.set(spot.x, 0.06, spot.z);
      bird.rotation.y = spot.heading;
      bird.scale.setScalar(spot.scale);
      return { bird, spot };
    });
  }, [scene, count]);
  return (
    <group>
      {birds.map(({ bird, spot }, i) => (
        <Bird key={i} object={bird} spot={spot} animations={animations} />
      ))}
    </group>
  );
}

function Bird({ object, spot, animations }: { object: Object3D; spot: FlockBird; animations: AnimationClip[] }) {
  const own = useMemo(() => animations.map((clip) => clipFor(clip, object)), [animations, object]);
  const { actions } = useAnimations(own, object);
  useEffect(() => {
    const action = actions[spot.clip];
    if (action) startClip(action, spot.offset, spot.speed);
  }, [actions, spot]);
  return <primitive object={object} />;
}

/** A sky dome: the horizon colour rising to the top, never fogged. */
function Sky({ look }: { look: Look }) {
  const uniforms = useMemo(
    () => ({ top: { value: new Color(look.sky.top) }, horizon: { value: new Color(look.sky.horizon) } }),
    [look],
  );
  return (
    <mesh scale={400} renderOrder={-1}>
      <sphereGeometry args={[1, 32, 16]} />
      <shaderMaterial
        side={BackSide}
        depthWrite={false}
        fog={false}
        uniforms={uniforms}
        vertexShader="varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }"
        fragmentShader="uniform vec3 top; uniform vec3 horizon; varying vec3 vDir; void main(){ float t = smoothstep(-0.05, 0.6, vDir.y); gl_FragColor = vec4(mix(horizon, top, t), 1.0); }"
      />
    </mesh>
  );
}

function Lights({ look }: { look: Look }) {
  const [x, y, z] = sunDirection(look.sun.elevation, look.sun.azimuth);
  return (
    <>
      <fog attach="fog" args={[look.fog.color, look.fog.near, look.fog.far]} />
      <hemisphereLight args={[look.fill.sky, look.fill.ground, look.fill.intensity * look.exposure]} />
      <directionalLight
        castShadow
        color={look.sun.color}
        intensity={look.sun.intensity * look.exposure}
        position={[x * 120, y * 120, z * 120]}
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
      {look.lamps.on &&
        [-12, 0, 12].flatMap((lx) =>
          [0, -14].map((lz) => (
            <pointLight
              key={`${lx}${lz}`}
              position={[lx, 2.3, lz]}
              color={look.lamps.color}
              intensity={look.lamps.intensity}
              distance={14}
              decay={2}
            />
          )),
        )}
    </>
  );
}

function Camera({ shot }: { shot: Shot }) {
  const s = SHOTS[shot];
  return (
    <PerspectiveCamera
      key={shot}
      makeDefault
      position={[s.position[0], s.position[1], s.position[2]]}
      fov={s.fov}
      near={0.1}
      far={900}
      onUpdate={(camera) => camera.lookAt(s.target[0], s.target[1], s.target[2])}
    />
  );
}

/** Counts frames, and says when the scene has drawn, for screenshots and the frame-rate readout. */
function Meter({ onFps }: { onFps: (fps: number) => void }) {
  const frames = useRef(0);
  const since = useRef(0);
  useFrame((state) => {
    frames.current++;
    const now = state.clock.elapsedTime;
    if (now - since.current >= 1) {
      const fps = Math.round(frames.current / (now - since.current));
      frames.current = 0;
      since.current = now;
      onFps(fps);
      (window as unknown as { __lookdev?: object }).__lookdev = { ready: true, fps };
    }
  });
  return null;
}

export function LookDevScene({
  mood,
  shot,
  flock,
  onFps,
}: {
  mood: Mood;
  shot: Shot;
  flock: number;
  onFps: (fps: number) => void;
}) {
  const look = LOOKS[mood];
  return (
    <Canvas shadows flat dpr={[1, 2]} gl={{ antialias: false, powerPreference: "high-performance" }}>
      <SoftShadows size={14} samples={12} focus={0.4} />
      <Camera shot={shot} />
      <Sky look={look} />
      <Lights look={look} />
      <Suspense fallback={null}>
        <Lit url={ASSETS.farm} />
        <Flock count={flock} />
        <Lit url={ASSETS.pickup} position={[-21, 0, 5]} rotation={[0, MathUtils.degToRad(-18), 0]} />
        {[0, 1, 2].map((i) => (
          <Lit
            key={`bag${i}`}
            url={ASSETS.feedBag}
            position={[-10.7, 0.02 + i * 0.17, -21.2 + (i % 2) * 0.05]}
            rotation={[0, Math.PI / 2 + i * 0.08, 0]}
          />
        ))}
        {[0, 1, 2, 3].map((i) => (
          <Lit key={`crate${i}`} url={ASSETS.eggTray} position={[-11.5 + (i % 2) * 0.34, (i >> 1) * 0.07, 12.4]} />
        ))}
      </Suspense>
      <Meter onFps={onFps} />
      <EffectComposer multisampling={0}>
        <SMAA />
        <Bloom
          mipmapBlur
          luminanceThreshold={look.bloom.threshold}
          intensity={look.bloom.intensity}
          radius={look.bloom.radius}
        />
        <HueSaturation saturation={look.grade.saturation} />
        <BrightnessContrast brightness={look.grade.brightness} contrast={look.grade.contrast} />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <Vignette offset={0.3} darkness={look.grade.vignette} />
      </EffectComposer>
    </Canvas>
  );
}
