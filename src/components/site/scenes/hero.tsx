"use client";

// The hero (9.11): one egg on the litter hatches as the page scrolls, then the camera pulls back
// through the house to the farm while the flock grows from day 1 to day 42, the batch's numbers
// moving beside it in HTML, and the scene gives way to the real app's screen. Loaded only at level
// 2 or more (SceneSlot), so three.js never reaches a phone that can't carry it.
import { ContactShadows, PerspectiveCamera, SoftShadows } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, ToneMapping, Vignette, HueSaturation } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as React from "react";
import {
  Color,
  type DirectionalLight,
  type Group,
  type Object3D,
  type PerspectiveCamera as Camera,
  Raycaster,
  Vector3,
} from "three";

import { SceneCanvas } from "@/components/site/scene/scene-canvas";
import { useScrollProgress } from "@/components/site/scene/progress";
import { Lights, Lit, Sky, useAsset } from "@/components/site/look-dev/scene";
import { layFlock } from "@/lib/3d/flock";
import { FlockDriver } from "@/lib/3d/flock-driver";
import { HatchDriver } from "@/lib/3d/hatch-driver";
import { birdScale, EGG_AT, heroCamera, shadowReach } from "@/lib/3d/hero-camera";
import { ASSETS } from "@/lib/3d/loaders";
import { LOOKS } from "@/lib/3d/look";
import { lightScene } from "@/lib/3d/materials";
import { heroAt, heroNumbers } from "@/lib/site/hero-story";
import type { Level } from "@/lib/site/tier";

/** The section the hero's scroll runs over (its sticky inside stays on screen). */
export const HERO_ID = "hero-story";

const LOOK = LOOKS.golden;

/** Where the egg really stands (on the floor the farm has there), for the camera to frame it. */
const eggAt = { current: [EGG_AT[0], EGG_AT[1], EGG_AT[2]] as [number, number, number] };

/** Warm wood-shaving litter under the egg, fading out at its edge (the house floor is plain further off). */
const LITTER_VERTEX = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const LITTER_FRAGMENT = `varying vec2 vUv; uniform vec3 color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float flake = hash(floor(vUv * 420.0)) * 0.18;
  gl_FragColor = vec4(color * (0.9 + flake), smoothstep(1.0, 0.35, r));
}`;

export default function HeroScene({ level }: { level: Level }) {
  // The section is the page's own (server-drawn), there before this module loads.
  const [section] = React.useState<React.RefObject<HTMLElement | null>>(() => ({
    current: typeof document === "undefined" ? null : document.getElementById(HERO_ID),
  }));
  const progress = useScrollProgress(section, { sticky: true });
  return (
    <SceneCanvas level={level} shadows flat>
      <World progress={progress} level={level} />
    </SceneCanvas>
  );
}

function World({ progress, level }: { progress: React.RefObject<number>; level: Level }) {
  const key = React.useRef<DirectionalLight>(null);
  return (
    <>
      <SoftShadows size={14} samples={level >= 3 ? 12 : 6} focus={0.4} />
      <Sky look={LOOK} />
      <Lights look={LOOK} extent={0.4} keyRef={key} />
      <React.Suspense fallback={null}>
        <Lit url={ASSETS.farm} />
        <Egg progress={progress} />
        <Flock progress={progress} count={level >= 3 ? 160 : 60} />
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
      <Director progress={progress} keyLightRef={key} />
      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={LOOK.bloom.threshold}
          intensity={LOOK.bloom.intensity}
          radius={LOOK.bloom.radius}
        />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <HueSaturation saturation={LOOK.grade.saturation} />
        <Vignette offset={0.3} darkness={LOOK.grade.vignette} />
      </EffectComposer>
    </>
  );
}

/** The egg on the litter (stood on the house's floor where it is), hatching as far as the story says. */
function Egg({ progress }: { progress: React.RefObject<number> }) {
  const gltf = useAsset(ASSETS.egg);
  const farm = useAsset(ASSETS.farm);
  const driver = React.useMemo(() => new HatchDriver(gltf.scene, gltf.animations), [gltf]);
  const floor = React.useMemo(() => floorAt(farm.scene, EGG_AT[0], EGG_AT[2]) ?? EGG_AT[1], [farm]);
  React.useEffect(() => () => driver.dispose(), [driver]);
  React.useLayoutEffect(() => {
    eggAt.current = [EGG_AT[0], floor, EGG_AT[2]];
  }, [floor]);
  const shadows = React.useRef<Group>(null);
  useFrame((_, delta) => {
    const f = heroAt(progress.current);
    driver.update(delta, f.hatch);
    if (shadows.current) shadows.current.visible = f.pull < 0.35;
  });
  const litter = React.useMemo(() => ({ color: { value: new Color("#c4a274") } }), []);
  return (
    <group position={[EGG_AT[0], floor, EGG_AT[2]]}>
      <primitive object={driver.scene} />
      <primitive object={driver.motes} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow renderOrder={1}>
        <circleGeometry args={[1.4, 48]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          uniforms={litter}
          vertexShader={LITTER_VERTEX}
          fragmentShader={LITTER_FRAGMENT}
        />
      </mesh>
      <group ref={shadows}>
        <ContactShadows
          position={[0, 0.003, 0]}
          scale={0.6}
          resolution={256}
          far={0.12}
          blur={1.6}
          opacity={0.75}
          color="#2a1a0e"
        />
      </group>
    </group>
  );
}

/** The height of the ground under (x, z): the first surface a ray straight down meets, or null. */
export function floorAt(scene: Object3D, x: number, z: number) {
  scene.updateMatrixWorld(true);
  const hit = new Raycaster(new Vector3(x, 3, z), new Vector3(0, -1, 0), 0, 6).intersectObject(scene, true)[0];
  return hit ? hit.point.y : null;
}

/** The batch: hidden while the egg hatches and the camera is still close, then broilers in house A growing on Ross 308's curve. */
function Flock({ progress, count }: { progress: React.RefObject<number>; count: number }) {
  const gltf = useAsset(ASSETS.birds);
  const camera = useThree((s) => s.camera);
  const group = React.useRef<Group>(null);
  const driver = React.useMemo(() => {
    const rig = gltf.scene.getObjectByName("BroilerRig")!;
    lightScene(rig);
    // Clear of the egg, so the newly hatched chick is never crowded by the flock in the close-up.
    const spots = layFlock(count).filter((b) => Math.hypot(b.x - EGG_AT[0], b.z - EGG_AT[2]) > 3);
    return new FlockDriver(rig, gltf.animations, spots);
  }, [gltf, count]);
  React.useEffect(() => () => driver.dispose(), [driver]);
  useFrame((state, delta) => {
    const f = heroAt(progress.current);
    if (group.current) group.current.visible = f.day > 0 && f.pull > 0.12;
    driver.setSize(birdScale(f.weightKg));
    driver.update(camera, state.clock.elapsedTime, delta);
  });
  return (
    <group ref={group}>
      {driver.objects.map((o) => (
        <primitive key={o.uuid} object={o} />
      ))}
    </group>
  );
}

/**
 * Each frame: the camera along its path, the key light's shadow reaching as far as the camera sees,
 * the batch's numbers into the page (only when they change), and the scene fading to the app's screen.
 */
function Director({
  progress,
  keyLightRef,
}: {
  progress: React.RefObject<number>;
  keyLightRef: React.RefObject<DirectionalLight | null>;
}) {
  const camera = React.useRef<Camera>(null);
  const aspect = useThree((s) => s.size.width / s.size.height);
  const gl = useThree((s) => s.gl);
  const shown = React.useRef("");
  useFrame(() => {
    const f = heroAt(progress.current);
    const c = camera.current;
    if (c) {
      const view = heroCamera(f.pull, aspect, eggAt.current);
      c.position.set(...view.position);
      if (Math.abs(c.fov - view.fov) > 0.01) {
        c.fov = view.fov;
        c.updateProjectionMatrix();
      }
      c.lookAt(...view.target);
    }
    const light = keyLightRef.current;
    if (light) {
      const reach = shadowReach(f.pull);
      const cam = light.shadow.camera;
      if (Math.abs(cam.right - reach) > reach * 0.02) {
        cam.left = cam.bottom = -reach;
        cam.right = cam.top = reach;
        cam.updateProjectionMatrix();
        light.shadow.bias = reach < 10 ? -0.0004 : -0.0006;
        light.shadow.normalBias = reach < 10 ? 0.012 : 0.09;
      }
    }
    const numbers = heroNumbers(f);
    const text = Object.values(numbers).join("|");
    if (text !== shown.current) {
      shown.current = text;
      for (const [name, value] of Object.entries(numbers)) {
        const el = document.querySelector<HTMLElement>(`#${HERO_ID} [data-hero-stat="${name}"]`);
        if (el) el.textContent = value;
      }
    }
    // The scene gives way to the real app at the end: the poster (the product) fades in as it fades out.
    const canvas = gl.domElement.closest<HTMLElement>(".s-scene-canvas");
    if (canvas) canvas.style.opacity = String(1 - f.screen);
    const poster = canvas?.parentElement?.querySelector<HTMLElement>(".s-scene-poster");
    if (poster) poster.style.opacity = String(f.screen);
  });
  return <PerspectiveCamera ref={camera} makeDefault near={0.02} far={900} />;
}
