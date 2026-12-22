# Bakes ambient occlusion into the farm kit, in Cycles (9.9b: the key light and the sky are real on
# the site, so only occlusion is baked): into vertex colours ("Light", exported as COLOR_0) on every
# object, and into a 1024² lightmap on the ground's second UV set ("Lightmap", exported as its
# occlusion texture on TEXCOORD_1). Then a dust grade: everything within 0.8 m of the ground darkens
# toward its foot (walls, posts, trunks, props), as red earth splashes up. Run after farm-kit.py with:
#
#   BAKE_SAMPLES = 64; AO_DISTANCE = 1.5; LIGHTMAP_PATH = "/tmp/farm-lightmap.png"
import bpy, math
sc=bpy.context.scene
try: sc.render.engine="CYCLES"
except TypeError as e: print(e)
sc.cycles.samples=BAKE_SAMPLES
try: sc.world.light_settings.distance=AO_DISTANCE
except Exception: pass
sc.render.bake.use_selected_to_active=False
meshes=[o for o in sc.objects if o.type=="MESH"]
ground=next(o for o in meshes if o.name=="Ground")
palette=bpy.data.materials["Palette"]
for o in meshes: o.data.materials[0]=palette
bpy.ops.object.select_all(action="DESELECT")
seen=set()
for o in meshes:
    if o is ground or o.data.name in seen: continue   # instances share their mesh: bake it once
    seen.add(o.data.name)
    me=o.data
    ca=me.color_attributes.get("Light") or me.color_attributes.new("Light","BYTE_COLOR","CORNER")
    me.color_attributes.active_color=ca; me.color_attributes.render_color_index=me.color_attributes.find("Light")
    o.select_set(True)
sc.render.bake.target="VERTEX_COLORS"
bpy.context.view_layer.objects.active=next(o for o in meshes if o.select_get())
bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
bpy.ops.object.select_all(action="DESELECT")

# The ground's lightmap: a top-down second UV set, its own bake material, baked into the active UV map.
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
for n in [n for n in nt.nodes if n.name in ("LightmapTarget","LightmapUV")]: nt.nodes.remove(n)
node=nt.nodes.new("ShaderNodeTexImage"); node.name="LightmapTarget"; node.image=img
uvn=nt.nodes.new("ShaderNodeUVMap"); uvn.name="LightmapUV"; uvn.uv_map="Lightmap"; nt.links.new(uvn.outputs[0],node.inputs[0])
nt.nodes.active=node
# Every slot on the ground points at the bake material while it bakes: Blender bakes into the active
# image of each material on the object, and the others' is the palette atlas.
slots=[m for m in me.materials]
for i in range(len(me.materials)): me.materials[i]=bake_mat
me.uv_layers.active=lm
ground.select_set(True); bpy.context.view_layer.objects.active=ground
sc.render.bake.target="IMAGE_TEXTURES"; sc.render.bake.margin=4
bpy.ops.object.bake(type="AO", target="IMAGE_TEXTURES")
for i,m in enumerate(slots): me.materials[i]=m
me.materials[0]=palette; me.uv_layers.active=me.uv_layers["UVMap"]
atlas=bpy.data.images.get("palette.png")
if atlas and atlas.is_dirty: atlas.reload()   # never export a bake by mistake in place of the atlas

# Occlusion never goes below FLOOR (the hemisphere fill still reaches into a house), and the dust grade.
FLOOR=globals().get("FLOOR",0.3)
UNOCCLUDED=("Paths","Puddles")
def smooth(a,b,x): t=min(max((x-a)/(b-a),0),1); return t*t*(3-2*t)
done=set()
for o in meshes:
    if o is ground or o.data.name in done: continue
    done.add(o.data.name)
    mw=o.matrix_world; ca=o.data.color_attributes["Light"]; loops=o.data.loops; verts=o.data.vertices
    for i,d in enumerate(ca.data):
        z=(mw @ verts[loops[i].vertex_index].co).z
        dust=0.78+0.22*smooth(0.0,0.8,z)
        r,g,b,a=d.color; v=max(FLOOR, r)*dust
        if o.name in UNOCCLUDED: v=1.0   # ribbons lying on the ground see the ground: never darken them
        d.color=(v,v,v,a)
px=list(img.pixels)
for i in range(0,len(px),4): v=max(FLOOR,px[i]); px[i]=px[i+1]=px[i+2]=v
img.pixels=px; img.filepath_raw=LIGHTMAP_PATH; img.file_format="PNG"; img.save()
print("baked AO:", len(seen), "meshes; lightmap", LIGHTMAP_PATH)
