import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Texture } from "three";
import { describe, expect, it } from "vitest";

import { bakedAoChunk, lightScene, litFrom } from "./materials";

describe("lighting a baked material", () => {
  it("keeps its map and lightmap and shades it flat and matte", () => {
    const map = new Texture();
    const ao = new Texture();
    const lit = litFrom(new MeshBasicMaterial({ name: "GroundPalette", map, aoMap: ao })) as MeshStandardMaterial;
    expect(lit).toBeInstanceOf(MeshStandardMaterial);
    expect(lit.name).toBe("GroundPalette");
    expect(lit.map).toBe(map);
    expect(lit.aoMap).toBe(ao);
    expect(lit.aoMapIntensity).toBe(0.45);
    expect(lit.flatShading).toBe(true);
    expect(lit.metalness).toBe(0);
  });

  it("turns the baked vertex colours into occlusion in the shader", () => {
    const lit = litFrom(new MeshBasicMaterial({ vertexColors: true }), {
      strength: 0.5,
      gain: 2,
    }) as MeshStandardMaterial;
    const shader = { fragmentShader: "a\n#include <color_fragment>\nb", vertexShader: "", uniforms: {} };
    lit.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).not.toContain("#include <color_fragment>");
    expect(shader.fragmentShader).toContain("mix( vec3( 1.0 ), clamp( vColor.rgb * 2.000, 0.0, 1.0 ), 0.500 )");
    expect(lit.customProgramCacheKey()).toMatch(/^baked-ao-/);
  });

  it("leaves a material without vertex colours or a lit one alone", () => {
    const plain = litFrom(new MeshBasicMaterial()) as MeshStandardMaterial;
    expect(plain.aoMapIntensity).toBe(0);
    expect(plain.onBeforeCompile.toString()).not.toContain("color_fragment");
    const already = new MeshStandardMaterial();
    expect(litFrom(already)).toBe(already);
  });

  it("writes the default occlusion chunk", () => {
    expect(bakedAoChunk()).toContain("0.500");
    expect(bakedAoChunk()).toContain("1.450");
  });
});

describe("lighting a scene", () => {
  it("lights every mesh, arrays of materials too, and lets them cast and take shadows", () => {
    const root = new Group();
    const one = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    const two = new Mesh(new BoxGeometry(), [new MeshBasicMaterial(), new MeshBasicMaterial()]);
    root.add(one, new Group().add(two));
    expect(lightScene(root)).toBe(2);
    expect(one.material).toBeInstanceOf(MeshStandardMaterial);
    expect((two.material as unknown[]).every((m) => m instanceof MeshStandardMaterial)).toBe(true);
    expect(one.castShadow && one.receiveShadow && two.castShadow).toBe(true);
  });
});
