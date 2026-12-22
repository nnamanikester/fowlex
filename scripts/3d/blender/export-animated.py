# Kit 2 (9.9). MATERIAL names the material put on every mesh ("Palette" by default); "" keeps each
# mesh's own. Custom attributes whose names start with "_" (the egg's _CRACKT) are exported too.
# Exports the current scene's meshes and armatures (not SKIP) as one GLB, baked light as COLOR_0,
# animations from the NLA tracks (one glTF animation per track name: Idle, Peck, Walk, Hatch).
# Run with GLB_PATH set; then `yarn 3d:prepare` and compress (docs/marketing-3d.md, step 8).
import bpy
sc=bpy.context.scene
SKIP=globals().get("SKIP",("Floor",))
palette=bpy.data.materials.get(globals().get("MATERIAL","Palette") or "")
bpy.ops.object.select_all(action="DESELECT")
for o in sc.objects:
    if o.name.startswith(SKIP): continue
    if o.type=="MESH":
        if palette: o.data.materials[0]=palette
        if "Light" in o.data.color_attributes: o.data.color_attributes.active_color=o.data.color_attributes["Light"]
        o.select_set(True)
    elif o.type in ("ARMATURE","EMPTY"): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=GLB_PATH, export_format="GLB", use_selection=True, use_active_scene=True,
    export_yup=True, export_apply=False, export_cameras=False, export_lights=False,
    export_vertex_color="ACTIVE", export_active_vertex_color_when_no_material=True, export_texcoords=True,
    export_normals=True, export_animations=True, export_animation_mode="NLA_TRACKS", export_skins=True,
    export_morph=True, export_image_format="AUTO", export_extras=False, export_attributes=True)
print("exported", GLB_PATH)
