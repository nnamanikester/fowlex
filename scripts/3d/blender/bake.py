# Bakes neutral daylight into the kit, in Cycles: vertex colours ("Light") on every object, and a 1024²
# lightmap on the ground's second UV set ("Lightmap"), then lifts both so nothing is darker than LIFT.
# The site tints them for the time of day. Run after farm-kit.py with:
#
#   BAKE_SAMPLES = 96; LIFT = 0.3; LIGHTMAP_PATH = "/tmp/farm-lightmap.png"
import bpy, math
sc=bpy.context.scene
try: sc.render.engine="CYCLES"
except TypeError as e: print(e)
sc.cycles.samples=BAKE_SAMPLES
sc.cycles.device="GPU" if bpy.context.preferences.addons.get("cycles") and bpy.context.preferences.addons["cycles"].preferences.has_active_device() else "CPU"
# Neutral daylight: a high soft white sun and a pale sky.
sun=bpy.data.objects.get("BakeSun") or bpy.data.objects.new("BakeSun",bpy.data.lights.new("BakeSun","SUN"))
if sun.name not in sc.objects: sc.collection.objects.link(sun)
for o in sc.objects:
    if o.type=="LIGHT" and o!=sun: o.hide_render=True
sun.hide_render=False
sun.data.energy=0.75; sun.data.color=(1,1,1); sun.data.angle=math.radians(8)
sun.rotation_euler=(math.radians(35),0,math.radians(-35))
w=bpy.data.worlds.get("BakeWorld") or bpy.data.worlds.new("BakeWorld"); w.use_nodes=True; sc.world=w
bg=next(n for n in w.node_tree.nodes if n.type=="BACKGROUND"); bg.inputs[0].default_value=(0.75,0.85,1,1); bg.inputs[1].default_value=0.3
meshes=[o for o in sc.objects if o.type=="MESH"]
palette=bpy.data.materials["Palette"]
for o in meshes: o.data.materials[0]=palette
ground=next(o for o in meshes if o.name.startswith("Ground"))
bpy.ops.object.select_all(action="DESELECT")
grey=bpy.data.materials.get("NeutralGround") or bpy.data.materials.new("NeutralGround")
grey.use_nodes=True
next(n for n in grey.node_tree.nodes if n.type=="BSDF_PRINCIPLED").inputs["Base Color"].default_value=(0.45,0.42,0.40,1)
ground.data.materials[0]=grey
# 1. Vertex colours for everything but the ground.
for o in meshes:
    if o is ground: continue
    me=o.data
    ca=me.color_attributes.get("Light") or me.color_attributes.new("Light","BYTE_COLOR","CORNER")
    me.color_attributes.active_color=ca
    me.color_attributes.render_color_index=me.color_attributes.find("Light")
    o.select_set(True)
sc.render.bake.target="VERTEX_COLORS"
bpy.context.view_layer.objects.active=[o for o in meshes if o is not ground][0]
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT","INDIRECT"}, target="VERTEX_COLORS")
bpy.ops.object.select_all(action="DESELECT")
# 2. The ground's lightmap: a top-down second UV set and its own bake material.
me=ground.data
lm=me.uv_layers.get("Lightmap") or me.uv_layers.new(name="Lightmap")
xs=[v.co.x for v in me.vertices]; ys=[v.co.y for v in me.vertices]
x0,x1,y0,y1=min(xs),max(xs),min(ys),max(ys)
for loop in me.loops:
    co=me.vertices[loop.vertex_index].co
    lm.data[loop.index].uv=((co.x-x0)/(x1-x0),(co.y-y0)/(y1-y0))
img=bpy.data.images.get("FarmLightmap") or bpy.data.images.new("FarmLightmap",1024,1024)
bake_mat=bpy.data.materials.get("GroundBake") or bpy.data.materials.new("GroundBake")
bake_mat.use_nodes=True; nt=bake_mat.node_tree
for n in list(nt.nodes):
    if n.type=="TEX_IMAGE" and n.name=="LightmapTarget": nt.nodes.remove(n)
node=nt.nodes.new("ShaderNodeTexImage"); node.name="LightmapTarget"; node.image=img
uvn=nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map="Lightmap"; nt.links.new(uvn.outputs[0],node.inputs[0])
nt.nodes.active=node
me.materials[0]=bake_mat
me.uv_layers.active=lm  # Blender bakes into the active UV map
ground.select_set(True); bpy.context.view_layer.objects.active=ground
sc.render.bake.target="IMAGE_TEXTURES"; sc.render.bake.margin=4
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT","INDIRECT"}, target="IMAGE_TEXTURES")
me.materials[0]=palette
me.uv_layers.active=me.uv_layers["UVMap"]
img.filepath_raw=LIGHTMAP_PATH; img.file_format="PNG"; img.save()
print("baked", len(meshes), "objects; lightmap", LIGHTMAP_PATH, sc.cycles.device)

# Ambient lift: nothing is darker than LIFT, so the inside of a house and the ground under a house
# stay readable (the site never draws real lights to fill them).
LIFT=globals().get("LIFT",0.3)
def lift(v): return LIFT+(1-LIFT)*v
for o in meshes:
    if o is ground: continue
    ca=o.data.color_attributes["Light"]
    for d in ca.data:
        r,g,b,a=d.color; d.color=(lift(r),lift(g),lift(b),a)
px=list(img.pixels)
for i in range(0,len(px),4): px[i]=lift(px[i]); px[i+1]=lift(px[i+1]); px[i+2]=lift(px[i+2])
img.pixels=px; img.save()
print("lifted", LIFT)
