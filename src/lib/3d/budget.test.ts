import { readFileSync } from "node:fs";

import { Document, NodeIO } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";

import { budgetFor, checkAll, checkFile, countTriangles, KB, readGlbJson, summarise } from "./budget";

/** A GLB with one mesh of `triangles` indexed triangles, used by `nodes` nodes, padded to `pad` bytes. */
async function glb({ triangles, nodes = 1, pad = 0 }: { triangles: number; nodes?: number; pad?: number }) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const position = doc
    .createAccessor()
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setBuffer(buffer);
  const indices = doc
    .createAccessor()
    .setType("SCALAR")
    .setArray(new Uint32Array(triangles * 3))
    .setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute("POSITION", position).setIndices(indices);
  const mesh = doc.createMesh().addPrimitive(prim);
  const scene = doc.createScene();
  for (let i = 0; i < nodes; i++) scene.addChild(doc.createNode().setMesh(mesh));
  if (pad) doc.createAccessor().setType("SCALAR").setArray(new Uint8Array(pad)).setBuffer(buffer);
  return new NodeIO().writeBinary(doc);
}

describe("reading a GLB", () => {
  it("reads the glTF JSON", async () => {
    const json = readGlbJson(await glb({ triangles: 2 }));
    expect(json.meshes).toHaveLength(1);
  });

  it("refuses anything that isn't a glTF 2 GLB", () => {
    expect(() => readGlbJson(new TextEncoder().encode('{"asset":{"version":"2.0"}}'))).toThrow("not a GLB file");
    const v1 = new Uint8Array(20);
    new DataView(v1.buffer).setUint32(0, 0x46546c67, true);
    new DataView(v1.buffer).setUint32(4, 1, true);
    expect(() => readGlbJson(v1)).toThrow("only glTF 2.0");
    new DataView(v1.buffer).setUint32(4, 2, true);
    expect(() => readGlbJson(v1)).toThrow("no JSON chunk");
  });
});

describe("counting triangles", () => {
  it("counts indexed triangles once per node that draws the mesh", async () => {
    expect(countTriangles(readGlbJson(await glb({ triangles: 100 })))).toBe(100);
    expect(countTriangles(readGlbJson(await glb({ triangles: 100, nodes: 3 })))).toBe(300);
  });

  it("counts unindexed lists, strips and fans, and no points or lines", () => {
    const accessors = [{ count: 12 }];
    const draw = (mode?: number, indices?: number) => ({
      accessors,
      meshes: [{ primitives: [{ mode, indices, attributes: { POSITION: 0 } }] }],
      nodes: [{ mesh: 0 }],
    });
    expect(countTriangles(draw())).toBe(4);
    expect(countTriangles(draw(5))).toBe(10);
    expect(countTriangles(draw(6))).toBe(10);
    expect(countTriangles(draw(1))).toBe(0);
    expect(countTriangles(draw(0))).toBe(0);
  });

  it("multiplies an instanced node by its instances and skips meshes nothing draws", () => {
    expect(
      countTriangles({
        accessors: [{ count: 30 }, { count: 50 }],
        meshes: [{ primitives: [{ indices: 0, attributes: {} }] }, { primitives: [{ indices: 0, attributes: {} }] }],
        nodes: [{ mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 1 } } } }, {}],
      }),
    ).toBe(500);
    expect(countTriangles({})).toBe(0);
    expect(countTriangles({ meshes: [{ primitives: [{ attributes: {} }] }], nodes: [{ mesh: 0 }] })).toBe(0);
  });
});

describe("budgets", () => {
  it("has one for each kit and for props", () => {
    expect(budgetFor("farm.glb")).toEqual({ maxBytes: 600 * KB, maxTriangles: 60_000 });
    expect(budgetFor("props/feeder.glb")).toEqual({ maxBytes: 300 * KB, maxTriangles: 10_000 });
    expect(budgetFor("props/deeper/feeder.glb")).toBeNull();
    expect(budgetFor("mystery.glb")).toBeNull();
  });

  it("passes a prop within its budget", async () => {
    const report = checkFile("props/feeder.glb", await glb({ triangles: 5_000 }));
    expect(report.problems).toEqual([]);
    expect(report.triangles).toBe(5_000);
  });

  it("measures a real compressed prop (meshopt and KTX2) without decoding it", () => {
    // The 9.6 toolkit test: TRELLIS, reduced in Blender, compressed with gltf-transform.
    const feeder = new Uint8Array(readFileSync(new URL("./fixtures/feeder.glb", import.meta.url)));
    const report = checkFile("props/feeder.glb", feeder);
    expect(report.triangles).toBe(4_100);
    expect(report.bytes).toBeLessThan(300 * KB);
    expect(report.problems).toEqual([]);
  });

  it("fails a prop over its triangles or its size", async () => {
    const heavy = checkFile("props/feeder.glb", await glb({ triangles: 10_001 }));
    expect(heavy.problems).toEqual(["draws 10,001 triangles, over its 10,000"]);
    const big = checkFile("props/feeder.glb", await glb({ triangles: 10, pad: 300 * KB }));
    expect(big.problems).toEqual([expect.stringMatching(/^is 300\.\d KB, over its 300\.0 KB budget$/)]);
  });

  it("fails a GLB with no budget, or one it can't read", async () => {
    expect(checkFile("mystery.glb", await glb({ triangles: 1 })).problems).toEqual([
      "has no budget: add one to BUDGETS in src/lib/3d/budget.ts",
    ]);
    expect(checkFile("props/broken.glb", new Uint8Array(4)).problems).toEqual(["can't be read: not a GLB file"]);
  });

  it("holds files that load together to their group's size", async () => {
    const prop = await glb({ triangles: 10, pad: 250 * KB });
    const files = ["a", "b", "c", "d"].map((n) => ({ path: `props/${n}.glb`, bytes: prop }));
    const result = checkAll(files);
    expect(result.reports.every((r) => r.problems.length === 0)).toBe(true);
    expect(result.groups.find((g) => g.name === "birds, egg and props kit")?.problem).toMatch(/over its 900\.0 KB/);
    expect(result.ok).toBe(false);
  });

  it("summarises each file and group, and says when there's nothing to check", async () => {
    const ok = checkAll([{ path: "props/feeder.glb", bytes: await glb({ triangles: 12 }) }]);
    expect(ok.ok).toBe(true);
    expect(summarise(ok)).toMatch(/^✓ props\/feeder\.glb: \d+\.\d KB, 12 triangles \/ 300\.0 KB, 10,000$/m);
    expect(summarise(ok)).toMatch(/^✓ home page: /m);

    const bad = checkAll([{ path: "mystery.glb", bytes: await glb({ triangles: 1 }) }]);
    expect(summarise(bad)).toMatch(/^✗ mystery\.glb: .* 1 triangles\n {4}mystery\.glb has no budget/m);

    expect(summarise(checkAll([]))).toMatch(/No GLB files to check\.$/);
  });
});
