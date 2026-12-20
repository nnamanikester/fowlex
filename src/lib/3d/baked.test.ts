import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { describe, expect, it } from "vitest";

import { prepareBaked } from "./baked";

function scene() {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const position = doc.createAccessor().setType("VEC3").setArray(new Float32Array(9)).setBuffer(buffer);
  const normal = doc.createAccessor().setType("VEC3").setArray(new Float32Array(9)).setBuffer(buffer);
  const material = doc.createMaterial("Palette");
  const lit = doc
    .createPrimitive()
    .setAttribute("POSITION", position)
    .setAttribute("NORMAL", normal)
    .setMaterial(material);
  const bare = doc.createPrimitive().setAttribute("POSITION", position).setMaterial(material);
  doc.createMesh("House").addPrimitive(lit).addPrimitive(bare);
  return { doc, material, lit, bare, normal };
}

describe("preparing a baked asset", () => {
  it("draws every material unlit", () => {
    const { doc, material } = scene();
    prepareBaked(doc);
    expect(material.getExtension("KHR_materials_unlit")).not.toBeNull();
  });

  it("drops normals, which an unlit material never reads, and keeps positions", () => {
    const { doc, lit, bare, normal } = scene();
    expect(prepareBaked(doc)).toBe(1);
    expect(lit.getAttribute("NORMAL")).toBeNull();
    expect(lit.getAttribute("POSITION")).not.toBeNull();
    expect(bare.getAttribute("NORMAL")).toBeNull();
    expect(normal.isDisposed()).toBe(true);
  });

  it("drops its morph targets' normals too, so no target moves a missing attribute", () => {
    const { doc, lit } = scene();
    const buffer = doc.getRoot().listBuffers()[0];
    const moved = doc.createAccessor().setType("VEC3").setArray(new Float32Array(9)).setBuffer(buffer);
    const bent = doc.createAccessor().setType("VEC3").setArray(new Float32Array(9)).setBuffer(buffer);
    const crack = doc.createPrimitiveTarget("Crack").setAttribute("POSITION", moved).setAttribute("NORMAL", bent);
    const flat = doc.createPrimitiveTarget("Flat").setAttribute("POSITION", moved); // no normals to drop
    lit.addTarget(crack).addTarget(flat);
    prepareBaked(doc);
    expect(flat.getAttribute("POSITION")).toBe(moved);
    expect(crack.getAttribute("NORMAL")).toBeNull();
    expect(crack.getAttribute("POSITION")).toBe(moved);
    expect(bent.isDisposed()).toBe(true);
  });

  it("keeps a normal accessor something else still uses", () => {
    const { doc, normal } = scene();
    doc.createPrimitive().setAttribute("POSITION", normal); // shares the accessor
    prepareBaked(doc);
    expect(normal.isDisposed()).toBe(false);
  });

  it("writes a GLB that declares the unlit extension", async () => {
    const { doc } = scene();
    prepareBaked(doc);
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const json = (await io.writeJSON(doc)).json;
    expect(json.extensionsUsed).toContain("KHR_materials_unlit");
  });
});
