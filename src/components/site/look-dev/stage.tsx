"use client";

// The birds' stage (9.9b): the family on a disc of litter, turning, each playing the chosen clip. For
// screenshots the turn and the clip's time can be pinned (?angle= and ?t=), so frames compare.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AnimationMixer, type Group, type Mesh } from "three";
import type { GLTF } from "three-stdlib";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import { type ClipName, clipFor } from "@/lib/3d/flock";
import { lightScene } from "@/lib/3d/materials";

/** The family in a row, left to right: chick, grower, broiler, layer (metres, on the disc). */
export const STAGE_BIRDS = [
  { rig: "ChickRig", x: -0.55 },
  { rig: "GrowerRig", x: -0.2 },
  { rig: "BroilerRig", x: 0.2 },
  { rig: "LayerRig", x: 0.62 },
] as const;

export function BirdStage({ gltf, clip, angle, time }: { gltf: GLTF; clip: ClipName; angle?: number; time?: number }) {
  const turn = useRef<Group>(null);
  const birds = useMemo(
    () =>
      STAGE_BIRDS.map(({ rig, x }) => {
        const source = gltf.scene.getObjectByName(rig);
        if (!source) return null;
        const bird = cloneSkinned(source);
        lightScene(bird);
        bird.traverse((n) => {
          if ((n as Mesh).isMesh) n.visible = n.name.endsWith("_LOD0");
        });
        bird.position.set(x, 0.02, 0);
        const mixer = new AnimationMixer(bird);
        const named = gltf.animations.find((a) => a.name === clip);
        const action = named ? mixer.clipAction(clipFor(named, bird)) : null;
        return { bird, mixer, action };
      }).filter((b) => b !== null),
    [gltf, clip],
  );
  useEffect(() => {
    // play() here, not when the birds are made: React may run this twice, and the cleanup stops them.
    for (const b of birds) {
      b.action?.play();
      if (time !== undefined) b.mixer.setTime(time);
    }
    return () => birds.forEach((b) => b.mixer.stopAllAction());
  }, [birds, time]);
  useFrame((_, delta) => {
    if (time === undefined) for (const b of birds) b.mixer.update(delta);
    if (turn.current)
      turn.current.rotation.y = angle !== undefined ? (angle * Math.PI) / 180 : turn.current.rotation.y + delta * 0.25;
  });
  return (
    <group ref={turn}>
      <mesh receiveShadow position={[0, -0.01, 0]}>
        <cylinderGeometry args={[1.05, 1.1, 0.04, 48]} />
        <meshStandardMaterial color="#c8ae84" roughness={0.95} />
      </mesh>
      {birds.map((b, i) => (
        <primitive key={i} object={b.bird} />
      ))}
    </group>
  );
}
