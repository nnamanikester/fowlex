import { existsSync, readFileSync } from "node:fs";

import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { describe, expect, it, vi } from "vitest";

import { ASSETS, configureLoader, SUPPORTED_EXTENSIONS } from "./loaders";

/** A GLB's JSON chunk (the 12-byte header, then the chunk's length and type, then the JSON). */
function gltfJson(path: string) {
  const bytes = readFileSync(path);
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString("utf8")) as {
    extensionsUsed?: string[];
    images?: { mimeType?: string }[];
  };
}

describe("loading the site's 3D", () => {
  it("decodes meshopt, and needs nothing else set up", () => {
    const gltf = { setMeshoptDecoder: vi.fn() };
    expect(configureLoader(gltf)).toBe(gltf);
    expect(gltf.setMeshoptDecoder).toHaveBeenCalledWith(MeshoptDecoder);
  });

  it("names files that exist, each using only what loads under the site's policy (never KTX2)", () => {
    for (const url of Object.values(ASSETS)) {
      expect(existsSync(`public${url}`), url).toBe(true);
      const json = gltfJson(`public${url}`);
      for (const ext of json.extensionsUsed ?? []) expect(SUPPORTED_EXTENSIONS, `${url}: ${ext}`).toContain(ext);
      for (const image of json.images ?? []) expect(["image/png", "image/webp"], url).toContain(image.mimeType);
    }
  });
});
