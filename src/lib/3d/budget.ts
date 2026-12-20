// The marketing site's 3D budgets (docs/marketing-3d.md), checked by `yarn 3d:budget` and in CI.
// A GLB is read from its JSON chunk only, so compressed files (meshopt, Draco, KTX2) are measured
// without decoding them.

export const KB = 1024;

/** One file's limits: its size on disk and the triangles it draws. */
export type Budget = { maxBytes: number; maxTriangles: number };

/** Several files that load together, held to one size between them. */
export type GroupBudget = { name: string; files: (path: string) => boolean; maxBytes: number };

/**
 * Every GLB under public/3d has a budget, matched by its path from public/3d (first match wins).
 * Phase 9: the farm kit (9.8), the birds and the hero egg (9.9), and props made with TRELLIS.2.
 */
export const BUDGETS: { match: RegExp; budget: Budget }[] = [
  { match: /^farm\.glb$/, budget: { maxBytes: 600 * KB, maxTriangles: 60_000 } },
  // Three chickens (chick, grower, adult) at ≤ 3k triangles each.
  { match: /^birds\.glb$/, budget: { maxBytes: 450 * KB, maxTriangles: 9_000 } },
  { match: /^egg\.glb$/, budget: { maxBytes: 150 * KB, maxTriangles: 6_000 } },
  { match: /^props\/[^/]+\.glb$/, budget: { maxBytes: 300 * KB, maxTriangles: 10_000 } },
];

export const GROUP_BUDGETS: GroupBudget[] = [
  { name: "birds, egg and props kit", files: (p) => /^(birds|egg)\.glb$|^props\//.test(p), maxBytes: 900 * KB },
  { name: "home page", files: () => true, maxBytes: 1_536 * KB },
];

export function budgetFor(path: string): Budget | null {
  return BUDGETS.find((b) => b.match.test(path))?.budget ?? null;
}

type Gltf = {
  accessors?: { count: number }[];
  meshes?: { primitives: { mode?: number; indices?: number; attributes: Record<string, number> }[] }[];
  nodes?: { mesh?: number; extensions?: { EXT_mesh_gpu_instancing?: { attributes: Record<string, number> } } }[];
};

const GLB_MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a; // "JSON"

/** The glTF JSON inside a GLB. Throws when the bytes aren't a GLB. */
export function readGlbJson(bytes: Uint8Array): Gltf {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) throw new Error("not a GLB file");
  if (view.getUint32(4, true) !== 2) throw new Error("only glTF 2.0 GLB files are supported");
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK || 20 + length > bytes.byteLength) {
    throw new Error("the GLB has no JSON chunk");
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as Gltf;
}

/** Triangles one primitive draws: lists (mode 4, the default), strips (5) and fans (6). */
function primitiveTriangles(gltf: Gltf, p: NonNullable<Gltf["meshes"]>[number]["primitives"][number]) {
  const mode = p.mode ?? 4;
  const accessor = p.indices ?? p.attributes.POSITION;
  const count = accessor === undefined ? 0 : (gltf.accessors?.[accessor]?.count ?? 0);
  if (mode === 4) return Math.floor(count / 3);
  if (mode === 5 || mode === 6) return Math.max(count - 2, 0);
  return 0; // points and lines draw no triangles
}

/**
 * Triangles the scene draws: each mesh once per node that uses it, times its instances when the
 * node is instanced (EXT_mesh_gpu_instancing). A mesh no node uses isn't drawn and isn't counted.
 */
export function countTriangles(gltf: Gltf) {
  const perMesh = (gltf.meshes ?? []).map((m) => m.primitives.reduce((n, p) => n + primitiveTriangles(gltf, p), 0));
  let total = 0;
  for (const node of gltf.nodes ?? []) {
    if (node.mesh === undefined) continue;
    const instancing = node.extensions?.EXT_mesh_gpu_instancing;
    const first = instancing ? Object.values(instancing.attributes)[0] : undefined;
    const instances = first === undefined ? 1 : (gltf.accessors?.[first]?.count ?? 1);
    total += (perMesh[node.mesh] ?? 0) * instances;
  }
  return total;
}

export type FileReport = { path: string; bytes: number; triangles: number; budget: Budget | null; problems: string[] };

const kb = (bytes: number) => `${(bytes / KB).toFixed(1)} KB`;

/** Measures one GLB against its budget. */
export function checkFile(path: string, bytes: Uint8Array): FileReport {
  const budget = budgetFor(path);
  const problems: string[] = [];
  let triangles = 0;
  try {
    triangles = countTriangles(readGlbJson(bytes));
  } catch (error) {
    problems.push(`can't be read: ${(error as Error).message}`);
  }
  if (!budget) {
    problems.push("has no budget: add one to BUDGETS in src/lib/3d/budget.ts");
  } else {
    if (bytes.byteLength > budget.maxBytes) {
      problems.push(`is ${kb(bytes.byteLength)}, over its ${kb(budget.maxBytes)} budget`);
    }
    if (triangles > budget.maxTriangles) {
      problems.push(
        `draws ${triangles.toLocaleString("en")} triangles, over its ${budget.maxTriangles.toLocaleString("en")}`,
      );
    }
  }
  return { path, bytes: bytes.byteLength, triangles, budget, problems };
}

/** Measures every GLB, then the groups they load in. `ok` is false when anything is over. */
export function checkAll(files: { path: string; bytes: Uint8Array }[]) {
  const reports = files.map((f) => checkFile(f.path, f.bytes));
  const groups = GROUP_BUDGETS.map((g) => {
    const bytes = reports.filter((r) => g.files(r.path)).reduce((n, r) => n + r.bytes, 0);
    const problem = bytes > g.maxBytes ? `${g.name} is ${kb(bytes)}, over its ${kb(g.maxBytes)} budget` : null;
    return { name: g.name, bytes, maxBytes: g.maxBytes, problem };
  });
  const ok = reports.every((r) => r.problems.length === 0) && groups.every((g) => !g.problem);
  return { reports, groups, ok };
}

/** The lines `yarn 3d:budget` prints. */
export function summarise(result: ReturnType<typeof checkAll>) {
  const lines = result.reports.map((r) => {
    const limit = r.budget ? ` / ${kb(r.budget.maxBytes)}, ${r.budget.maxTriangles.toLocaleString("en")}` : "";
    const head = `${r.problems.length ? "✗" : "✓"} ${r.path}: ${kb(r.bytes)}, ${r.triangles.toLocaleString("en")} triangles${limit}`;
    return [head, ...r.problems.map((p) => `    ${r.path} ${p}`)].join("\n");
  });
  for (const g of result.groups) {
    lines.push(`${g.problem ? "✗" : "✓"} ${g.name}: ${kb(g.bytes)} / ${kb(g.maxBytes)}`);
  }
  if (result.reports.length === 0) lines.push("No GLB files to check.");
  return lines.join("\n");
}
