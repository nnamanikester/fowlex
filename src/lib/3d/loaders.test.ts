import { existsSync } from "node:fs";

import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { describe, expect, it, vi } from "vitest";

import { ASSETS, BASIS_PATH, configureLoader, ktx2For } from "./loaders";

function fakeKtx2() {
  const loader = { setTranscoderPath: vi.fn(), detectSupport: vi.fn() };
  loader.setTranscoderPath.mockReturnValue(loader);
  loader.detectSupport.mockReturnValue(loader);
  return loader;
}

describe("loading the site's 3D", () => {
  it("decodes meshopt and transcodes KTX2 from the self-hosted transcoder", () => {
    const ktx2 = fakeKtx2();
    const gltf = { setMeshoptDecoder: vi.fn(), setKTX2Loader: vi.fn() };
    const renderer = {};
    configureLoader(gltf as never, renderer as never, () => ktx2 as never);
    expect(gltf.setMeshoptDecoder).toHaveBeenCalledWith(MeshoptDecoder);
    expect(ktx2.setTranscoderPath).toHaveBeenCalledWith(BASIS_PATH);
    expect(ktx2.detectSupport).toHaveBeenCalledWith(renderer);
    expect(gltf.setKTX2Loader).toHaveBeenCalledWith(ktx2);
  });

  it("shares one KTX2 loader per renderer", () => {
    const make = vi.fn(() => fakeKtx2() as never);
    const renderer = {};
    expect(ktx2For(renderer as never, make)).toBe(ktx2For(renderer as never, make));
    expect(make).toHaveBeenCalledTimes(1);
    ktx2For({} as never, make);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it("names files that exist, and the transcoder is there", () => {
    for (const url of Object.values(ASSETS)) expect(existsSync(`public${url}`), url).toBe(true);
    expect(existsSync(`public${BASIS_PATH}basis_transcoder.js`)).toBe(true);
    expect(existsSync(`public${BASIS_PATH}basis_transcoder.wasm`)).toBe(true);
  });
});
