// Prepares a baked asset for the site (docs/marketing-3d.md, step 8): its light is already in its
// vertex colours and lightmap, so the browser draws it unlit. That makes normals dead weight.
import type { Document } from "@gltf-transform/core";
import { KHRMaterialsUnlit } from "@gltf-transform/extensions";

/**
 * Marks every material unlit (KHR_materials_unlit) and removes every primitive's normals. Returns
 * how many primitives lost their normals. Run it before compressing.
 */
export function prepareBaked(doc: Document) {
  const unlit = doc.createExtension(KHRMaterialsUnlit);
  for (const material of doc.getRoot().listMaterials()) {
    material.setExtension("KHR_materials_unlit", unlit.createUnlit());
  }
  let stripped = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const normal = prim.getAttribute("NORMAL");
      if (!normal) continue;
      prim.setAttribute("NORMAL", null);
      if (normal.listParents().every((p) => p.propertyType === "Root")) normal.dispose();
      stripped++;
    }
  }
  return stripped;
}
