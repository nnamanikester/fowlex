import { describe, expect, it } from "vitest";

import { chooseLevel, detect, gpuClass, LEVEL_SCRIPT, LITE_KEY, readSignals, setLevel, type Signals } from "./tier";

const base: Signals = {
  lite: false,
  saveData: false,
  reducedMotion: false,
  network: "4g",
  memoryGb: 4,
  cores: 8,
  gpu: null,
};
const level = (over: Partial<Signals>) => chooseLevel({ ...base, ...over });

describe("how much 3D a visit gets", () => {
  it("is a poster for Lite, Data Saver, reduced motion, 2G or no WebGL", () => {
    expect(level({ lite: true, gpu: "strong" })).toBe(0);
    expect(level({ saveData: true, gpu: "strong" })).toBe(0);
    expect(level({ reducedMotion: true, gpu: "strong" })).toBe(0);
    expect(level({ network: "2g" })).toBe(0);
    expect(level({ network: "slow-2g" })).toBe(0);
    expect(level({ gpu: "none" })).toBe(0);
  });

  it("is the image sequence on 3G, a weak GPU, or a phone with 2 GB or 2 cores", () => {
    expect(level({ network: "3g", gpu: "strong" })).toBe(1);
    expect(level({ gpu: "weak" })).toBe(1);
    expect(level({ memoryGb: 2 })).toBe(1);
    expect(level({ cores: 2 })).toBe(1);
  });

  it("is everything for a strong GPU (or 8 GB and 8 cores) on a fast network, else lighter 3D", () => {
    expect(level({ gpu: "strong" })).toBe(3);
    expect(level({ gpu: null, memoryGb: 8, cores: 8 })).toBe(3);
    expect(level({ network: null, gpu: "strong" })).toBe(3);
    expect(level({})).toBe(2);
    expect(level({ memoryGb: null, cores: null })).toBe(2);
  });
});

describe("the GPU, from WebGL's renderer string", () => {
  it("knows software renderers and budget phone chips as weak, recent ones as strong", () => {
    for (const r of [
      "Google SwiftShader",
      "Mali-G52 MC2",
      "Mali-T860",
      "Adreno (TM) 506",
      "PowerVR Rogue GE8320",
      "Intel(R) HD Graphics 520",
    ])
      expect(gpuClass(r), r).toBe("weak");
    for (const r of [
      "Apple M2",
      "Apple GPU",
      "NVIDIA GeForce RTX 3060",
      "Adreno (TM) 730",
      "Mali-G78 MP20",
      "Intel(R) Iris(R) Xe Graphics",
    ])
      expect(gpuClass(r), r).toBe("strong");
    expect(gpuClass("ANGLE (Unknown)")).toBeNull();
    expect(gpuClass(null)).toBeNull();
  });
});

describe("reading the browser", () => {
  const fakeWindow = ({
    search = "",
    stored = null as string | null,
    storageThrows = false,
    connection = undefined as object | undefined,
    reduce = false,
    webgl = "Apple M1" as string | null | false,
    memory = 8 as number | null,
  } = {}) =>
    ({
      location: { search },
      localStorage: {
        getItem: (k: string) => {
          if (storageThrows) throw new Error("blocked");
          return k === LITE_KEY ? stored : null;
        },
      },
      navigator: { connection, deviceMemory: memory ?? undefined, hardwareConcurrency: 8 },
      matchMedia: () => ({ matches: reduce }),
      document: {
        createElement: () => ({
          getContext: () =>
            webgl === false
              ? null
              : {
                  getExtension: (name: string) =>
                    name === "WEBGL_debug_renderer_info"
                      ? webgl
                        ? { UNMASKED_RENDERER_WEBGL: 1 }
                        : null
                      : { loseContext: () => {} },
                  getParameter: () => webgl,
                },
        }),
      },
    }) as unknown as Window;

  it("reads Lite from the address or the remembered choice, Data Saver, the network, memory and the GPU", () => {
    expect(readSignals(fakeWindow({ connection: { saveData: true, effectiveType: "3g" } }))).toEqual({
      lite: false,
      saveData: true,
      reducedMotion: false,
      network: "3g",
      memoryGb: 8,
      cores: 8,
      gpu: "strong",
    });
    expect(readSignals(fakeWindow({ search: "?lite=1" })).lite).toBe(true);
    expect(readSignals(fakeWindow({ stored: "1" })).lite).toBe(true);
    expect(readSignals(fakeWindow({ storageThrows: true })).lite).toBe(false);
    expect(readSignals(fakeWindow({ reduce: true })).reducedMotion).toBe(true);
  });

  it("is unsure of what the browser doesn't say, and sees no WebGL as none", () => {
    const s = readSignals(fakeWindow({ connection: { effectiveType: "5g" }, memory: null, webgl: null }));
    expect(s).toMatchObject({ network: null, memoryGb: null, gpu: null });
    expect(readSignals(fakeWindow({ webgl: false })).gpu).toBe("none");
    const broken = fakeWindow();
    (broken.document as unknown as { createElement: () => never }).createElement = () => {
      throw new Error("no canvas");
    };
    expect(readSignals(broken).gpu).toBeNull();
  });
});

describe("choosing before the first paint", () => {
  const page = (gpu: string) => {
    const html = { dataset: {} as Record<string, string> };
    return {
      location: { search: "" },
      localStorage: { getItem: () => null },
      navigator: { deviceMemory: 4, hardwareConcurrency: 8 },
      matchMedia: () => ({ matches: false }),
      document: {
        documentElement: html,
        createElement: () => ({
          getContext: () => ({
            getExtension: (n: string) =>
              n === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 1 } : { loseContext: () => {} },
            getParameter: () => gpu,
          }),
        }),
      },
    } as unknown as Window;
  };

  it("runs the very same code inline, from its source, and marks the page with the level", () => {
    for (const [gpu, level] of [
      ["Apple M2", "3"],
      ["Mali-G52", "1"],
      ["ANGLE (Unknown)", "2"],
    ]) {
      const win = page(gpu);
      new Function("window", LEVEL_SCRIPT)(win);
      expect(win.document.documentElement.dataset.level, gpu).toBe(level);
      // The app's own detect agrees.
      expect(String(detect(page(gpu))), gpu).toBe(level);
      expect(setLevel(win.document)).toBe(Number(level));
    }
  });

  it("leaves the poster when anything goes wrong, and reads back only a real level", () => {
    expect(() => new Function("window", LEVEL_SCRIPT)({})).not.toThrow();
    for (const v of [undefined, "", "4", "x"]) {
      const doc = { documentElement: { dataset: v === undefined ? {} : { level: v } } } as unknown as Document;
      expect(setLevel(doc), String(v)).toBeNull();
    }
  });
});
