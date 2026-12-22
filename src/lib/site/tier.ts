// Safe for the browser: data only.

/**
 * How much the site moves for a visitor (9.10), chosen once per visit from their phone and network:
 *
 * - 0: everything shown finished, nothing moving, and no animation code downloaded (Lite mode, Data
 *   Saver, reduced motion, 2G, no WebGL).
 * - 1 to 3: the scroll-drawn sections play (docs/marketing-motion.md). The site's vector motion is
 *   light enough that 1, 2 and 3 play the same; the levels above 0 stay for anything heavier later.
 */
export type Level = 0 | 1 | 2 | 3;

export type Signals = {
  /** The visitor chose Lite mode (remembered), or ?lite=1. */
  lite: boolean;
  /** The browser's Data Saver (navigator.connection.saveData). */
  saveData: boolean;
  /** prefers-reduced-motion: reduce. */
  reducedMotion: boolean;
  /** navigator.connection.effectiveType, when the browser says. */
  network: "slow-2g" | "2g" | "3g" | "4g" | null;
  /** navigator.deviceMemory in GB, when the browser says (Chrome rounds: 0.25 to 8). */
  memoryGb: number | null;
  /** navigator.hardwareConcurrency. */
  cores: number | null;
  /** What WebGL says the GPU is ("weak", "strong", or null when it can't tell); "none": no WebGL at all. */
  gpu: "none" | "weak" | "strong" | null;
};

/** The visitor's own choice, remembered in the browser (per-viewer convenience, never required). */
export const LITE_KEY = "fowlex.lite";

/**
 * Everything that chooses the level, in one self-contained function (it refers to nothing outside
 * itself), so the page can run the very same code inline, before its first paint, from its source
 * (LEVEL_SCRIPT): the layout is right for the level from the start, and nothing shifts.
 */
export function tier() {
  /**
   * GPUs too weak for the scenes, by the renderer string WebGL gives: software renderers, and the
   * older and budget mobile chips common in mid-range Android phones; and recent strong ones.
   */
  const weak = [
    /swiftshader|llvmpipe|software|microsoft basic render/i,
    /mali-(4|t[6-8]|g31|g51|g52)\d*/i,
    /adreno \(tm\) [2-5]\d\d|adreno [2-5]\d\d/i,
    /powervr|sgx|ge8\d{3}/i,
    /intel.*(hd graphics [2-5]\d{2,3}|gma)/i,
  ];
  const strong = [
    /apple (m\d|gpu)/i,
    /nvidia|geforce|rtx|quadro/i,
    /radeon (rx|pro)/i,
    /adreno \(tm\) (6[4-9]\d|7\d\d)|adreno (6[4-9]\d|7\d\d)/i,
    /mali-g(7[1-9]|[89]\d|7\d\d)/i,
    /intel.*(iris|arc)/i,
  ];

  /** "weak", "strong" or null (can't tell) from WebGL's renderer string. */
  function gpuClass(renderer: string | null): "weak" | "strong" | null {
    if (!renderer) return null;
    if (weak.some((r) => r.test(renderer))) return "weak";
    if (strong.some((r) => r.test(renderer))) return "strong";
    return null;
  }

  /**
   * The level for these signals. Anything that asks for less wins: Lite, Data Saver, reduced motion,
   * a 2G network or no WebGL is a poster; a weak GPU, a 3G network or a phone with 2 GB or 2 cores is
   * the image sequence; a strong GPU (or 8 GB and 8 cores) is everything; anything else lighter 3D.
   */
  function chooseLevel(s: Signals): Level {
    if (s.lite || s.saveData || s.reducedMotion || s.gpu === "none") return 0;
    if (s.network === "slow-2g" || s.network === "2g") return 0;
    if (s.gpu === "weak" || s.network === "3g") return 1;
    if (s.memoryGb !== null && s.memoryGb <= 2) return 1;
    if (s.cores !== null && s.cores <= 2) return 1;
    const strongDevice = s.gpu === "strong" || ((s.memoryGb ?? 0) >= 8 && (s.cores ?? 0) >= 8);
    return strongDevice ? 3 : 2;
  }

  /** What WebGL says the GPU is, without keeping a context alive. */
  function readGpu(doc: Document): Signals["gpu"] {
    try {
      const canvas = doc.createElement("canvas");
      const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
      if (!gl) return "none";
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return gpuClass(renderer);
    } catch {
      return null;
    }
  }

  /** Reads the signals from a browser window. Anything the browser doesn't say is null. */
  function readSignals(win: Window): Signals {
    const nav = win.navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
      deviceMemory?: number;
    };
    let lite = new URLSearchParams(win.location.search).get("lite") === "1";
    try {
      lite = lite || win.localStorage.getItem("fowlex.lite") === "1";
    } catch {
      // Storage blocked: Lite is only what the address says.
    }
    const network = nav.connection?.effectiveType;
    return {
      lite,
      saveData: nav.connection?.saveData === true,
      reducedMotion: win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
      network: network === "slow-2g" || network === "2g" || network === "3g" || network === "4g" ? network : null,
      memoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
      cores: typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : null,
      gpu: readGpu(win.document),
    };
  }

  /**
   * The level for this window, written on <html data-level> for CSS (and read back by the app).
   * `?level=0` to `3` in the address sets it outright, to see each version on one device.
   */
  function detect(win: Window): Level {
    const asked = new URLSearchParams(win.location.search).get("level");
    const level =
      asked === "0" || asked === "1" || asked === "2" || asked === "3"
        ? (Number(asked) as Level)
        : chooseLevel(readSignals(win));
    win.document.documentElement.dataset.level = String(level);
    return level;
  }

  return { gpuClass, chooseLevel, readSignals, detect };
}

export const { gpuClass, chooseLevel, readSignals, detect } = tier();

/**
 * The inline script the site's layout runs before its first paint: the same code as above, from
 * its own source, setting <html data-level>. Anything going wrong leaves the poster (level 0).
 */
export const LEVEL_SCRIPT = `try{(${tier.toString()})().detect(window)}catch(e){}`;

/** The level the inline script set, if it ran; null otherwise. */
export function setLevel(doc: Document): Level | null {
  const raw = doc.documentElement.dataset.level;
  const value = raw ? Number(raw) : NaN;
  return value === 0 || value === 1 || value === 2 || value === 3 ? value : null;
}
