# Exports the kit's scene as one GLB: the palette material on everything, baked light as COLOR_0, and
# the ground's lightmap as its occlusion texture on TEXCOORD_1 (the site uses it as three.js's
# lightMap). Run after bake.py with GLB_PATH = "/tmp/farm-raw.glb", then `yarn 3d:prepare` and compress
# (docs/marketing-3d.md).
import bpy
sc=bpy.context.scene
palette=bpy.data.materials["Palette"]
lm=bpy.data.images["FarmLightmap"]
# The ground's own material: the palette plus the lightmap through glTF's occlusion slot.
gmat=bpy.data.materials.get("GroundPalette") or palette.copy(); gmat.name="GroundPalette"
nt=gmat.node_tree
for n in [n for n in nt.nodes if n.name in ("LightmapTex","LightmapUV","SepLM") or (n.type=="GROUP" and n.node_tree and n.node_tree.name=="glTF Material Output")]: nt.nodes.remove(n)
grp=bpy.data.node_groups.get("glTF Material Output")
if not grp:
    grp=bpy.data.node_groups.new("glTF Material Output","ShaderNodeTree")
    grp.interface.new_socket("Occlusion",in_out="INPUT",socket_type="NodeSocketFloat")
gn=nt.nodes.new("ShaderNodeGroup"); gn.node_tree=grp
t=nt.nodes.new("ShaderNodeTexImage"); t.name="LightmapTex"; t.image=lm
uvn=nt.nodes.new("ShaderNodeUVMap"); uvn.name="LightmapUV"; uvn.uv_map="Lightmap"
sep=nt.nodes.new("ShaderNodeSeparateColor"); sep.name="SepLM"
nt.links.new(uvn.outputs[0],t.inputs[0]); nt.links.new(t.outputs[0],sep.inputs[0]); nt.links.new(sep.outputs[0],gn.inputs[0])
for o in sc.objects:
    if o.type!="MESH": continue
    o.data.materials[0]= gmat if o.name.startswith("Ground") else palette
    if not o.name.startswith("Ground"):
        o.data.color_attributes.active_color=o.data.color_attributes["Light"]
bpy.ops.object.select_all(action="DESELECT")
for o in sc.objects:
    if o.type=="MESH": o.select_set(True)
bpy.ops.export_scene.gltf(filepath=GLB_PATH, export_format="GLB", use_selection=True, export_yup=True,
    export_apply=True, export_cameras=False, export_lights=False, export_vertex_color="ACTIVE",
    export_active_vertex_color_when_no_material=True, export_texcoords=True, export_normals=True,
    export_image_format="AUTO", export_extras=False, use_active_scene=True)
print("exported", GLB_PATH)
