"use client";

// The hero egg's stage (9.9b part D): the egg on a disc of litter, hatching by progress (0-1: ?p= for
// screenshots, else an idle loop), with the shell's wrap and rim and dust in the light (HatchDriver).
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import type { GLTF } from "three-stdlib";

import { HatchDriver } from "@/lib/3d/hatch-driver";

export function EggStage({ gltf, progress }: { gltf: GLTF; progress?: number }) {
  const driver = useMemo(() => new HatchDriver(gltf.scene, gltf.animations), [gltf]);
  useEffect(() => () => driver.dispose(), [driver]);
  useFrame((_, delta) => driver.update(delta, progress));
  return (
    <group>
      <primitive object={driver.scene} />
      <primitive object={driver.motes} />
      <mesh receiveShadow position={[0, -0.002, 0]}>
        <cylinderGeometry args={[0.32, 0.34, 0.004, 64]} />
        <meshStandardMaterial color="#c8ae84" roughness={0.95} />
      </mesh>
    </group>
  );
}
