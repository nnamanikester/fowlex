# Bakes the birds' ambient occlusion in rest pose, in Cycles, then writes each corner's whole colour into
# the vertex colours the site reads ("Light", exported as COLOR_0): its palette colour (from the swatch
# its UV sits on) × the feathers' gradient ("Tint", from birds.py) × occlusion. The birds then need no
# texture: they export with a plain white material ("BirdColour") and are lit on the site (normals
# kept). Occlusion never goes below FLOOR. Run after birds.py with: BAKE_SAMPLES = 64; FLOOR = 0.4
import bpy
PAL=["charcoal","charcoal-mid","comb-red","cream","brand-teal","teal-light","laterite-deep","laterite","laterite-light","dust","litter","shavings","feed","leaf-dark","leaf","dry-grass","bark","zinc","zinc-shade","zinc-rust","block","block-light","timber","mesh","tarpaulin","broiler","layer-brown","beak","egg","bag-green","sky-noon","lamp"]
sc=bpy.context.scene
try: sc.render.engine="CYCLES"
except TypeError as e: print(e)
sc.cycles.samples=BAKE_SAMPLES
try: sc.world.light_settings.distance=0.12
except Exception: pass
arms=[o for o in sc.objects if o.type=="ARMATURE"]
for a in arms: a.data.pose_position="REST"
palette=bpy.data.materials["Palette"]
meshes=[o for o in sc.objects if o.type=="MESH"]
seen=set(); bake=[]
for o in meshes:
    o.data.materials[0]=palette
    if o.data.name in seen: continue          # the grower shares the broiler's meshes
    seen.add(o.data.name); bake.append(o)
bpy.ops.object.select_all(action="DESELECT")
for o in bake:
    me=o.data; ca=me.color_attributes.get("Light") or me.color_attributes.new("Light","BYTE_COLOR","CORNER")
    me.color_attributes.active_color=ca; me.color_attributes.render_color_index=me.color_attributes.find("Light")
    o.select_set(True)
bpy.context.view_layer.objects.active=bake[0]
sc.render.bake.target="VERTEX_COLORS"
bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
FLOOR=globals().get("FLOOR",0.4)
HEX={"charcoal":"#0e212a","charcoal-mid":"#16303c","comb-red":"#ba2234","cream":"#fbf6ee","brand-teal":"#3a7a92","teal-light":"#c3d7df","laterite-deep":"#8e3b1f","laterite":"#b5532b","laterite-light":"#d27a4a","dust":"#e3a877","litter":"#c8ae84","shavings":"#e8d9b5","feed":"#c99a4b","leaf-dark":"#3f5a2a","leaf":"#6b8a3a","dry-grass":"#b89b4e","bark":"#5a3e2b","zinc":"#b9c1c4","zinc-shade":"#8c979b","zinc-rust":"#9a5a3a","block":"#a8a39a","block-light":"#cfcac0","timber":"#8a6241","mesh":"#4a5458","tarpaulin":"#2f6fa8","broiler":"#f2eee6","layer-brown":"#9c5a2e","beak":"#e0b040","egg":"#c99a6b","bag-green":"#2e7d4f","sky-noon":"#9cc7de","lamp":"#ffd27a"}
def linear(h):
    c=[int(h[i:i+2],16)/255 for i in (1,3,5)]
    return [x/12.92 if x<=0.04045 else ((x+0.055)/1.055)**2.4 for x in c]
CELL={}
for k,name in enumerate(PAL): CELL[(k%8, k//8)]=linear(HEX[name])
def colour_of(u,v):
    return CELL[(min(int(u*8),7), min(int((1-v)*4),3))]
white=bpy.data.materials.get("BirdColour") or bpy.data.materials.new("BirdColour")
white.use_nodes=True
bs=next(n for n in white.node_tree.nodes if n.type=="BSDF_PRINCIPLED")
bs.inputs["Base Color"].default_value=(1,1,1,1); bs.inputs["Roughness"].default_value=0.85
for o in bake:
    me=o.data; light=me.color_attributes["Light"].data; tint=me.color_attributes.get("Tint"); uvl=me.uv_layers["UVMap"].data
    for i,d in enumerate(light):
        ao=max(FLOOR, d.color[0])
        t=tint.data[i].color if tint else (1,1,1,1)
        base=colour_of(*uvl[i].uv)
        d.color=(min(base[0]*ao*t[0],1),min(base[1]*ao*t[1],1),min(base[2]*ao*t[2],1),1)
    me.color_attributes.active_color=me.color_attributes["Light"]
for o in meshes: o.data.materials[0]=white
for a in arms: a.data.pose_position="POSE"
print("baked", [o.name for o in bake])
