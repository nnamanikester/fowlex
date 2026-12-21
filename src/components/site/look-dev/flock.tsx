"use client";

// A flock drawn by distance (src/lib/3d/flock-driver.ts): animated near the camera, instanced and
// simpler further off.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import type { GLTF } from "three-stdlib";

import { layFlock } from "@/lib/3d/flock";
import { FlockDriver } from "@/lib/3d/flock-driver";
import { lightScene } from "@/lib/3d/materials";

/** `count` broilers in house A. */
export function Flock({ gltf, count, rigName = "BroilerRig" }: { gltf: GLTF; count: number; rigName?: string }) {
  const camera = useThree((s) => s.camera);
  const driver = useMemo(() => {
    const rig = gltf.scene.getObjectByName(rigName)!;
    lightScene(rig);
    return new FlockDriver(rig, gltf.animations, layFlock(count));
  }, [gltf, rigName, count]);
  useEffect(() => () => driver.dispose(), [driver]);
  useFrame((state, delta) => driver.update(camera, state.clock.elapsedTime, delta));
  return (
    <group>
      {driver.objects.map((o) => (
        <primitive key={o.uuid} object={o} />
      ))}
    </group>
  );
}
