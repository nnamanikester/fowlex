# Kit 2 (9.9). Bakes neutral daylight into the vertex colours ("Light") of every mesh in the current scene, in rest
# pose, then lifts it (nothing darker than LIFT). For kit 2 (birds, the egg, props): no lightmap,
# since they move. Set BAKE_SAMPLES and LIFT first; meshes named in SKIP are left out (the floor).
import bpy, math
sc=bpy.context.scene
try: sc.render.engine="CYCLES"
except TypeError as e: print(e)
sc.cycles.samples=BAKE_SAMPLES
arms=[o for o in sc.objects if o.type=="ARMATURE"]
for a in arms: a.data.pose_position="REST"
sun=bpy.data.objects.get("BakeSun2") or bpy.data.objects.new("BakeSun2",bpy.data.lights.new("BakeSun2","SUN"))
if sun.name not in sc.objects: sc.collection.objects.link(sun)
hidden=[]
for o in sc.objects:
    if o.type=="LIGHT" and o!=sun and not o.hide_render: o.hide_render=True; hidden.append(o)
sun.hide_render=False; sun.data.energy=0.75; sun.data.angle=math.radians(10); sun.rotation_euler=(math.radians(35),0,math.radians(-35))
w=bpy.data.worlds.get("BakeWorld") or bpy.data.worlds.new("BakeWorld"); w.use_nodes=True
prev_world=sc.world; sc.world=w
bg=next(n for n in w.node_tree.nodes if n.type=="BACKGROUND"); bg.inputs[0].default_value=(0.75,0.85,1,1); bg.inputs[1].default_value=0.3
SKIP=globals().get("SKIP",("Floor",))
meshes=[o for o in sc.objects if o.type=="MESH" and not o.name.startswith(SKIP)]
for o in meshes: o.data.materials[0]=bpy.data.materials["Palette"]  # a preview material may be on them
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    me=o.data; ca=me.color_attributes.get("Light") or me.color_attributes.new("Light","BYTE_COLOR","CORNER")
    me.color_attributes.active_color=ca; me.color_attributes.render_color_index=me.color_attributes.find("Light"); o.select_set(True)
bpy.context.view_layer.objects.active=meshes[0]
sc.render.bake.target="VERTEX_COLORS"
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT","INDIRECT"}, target="VERTEX_COLORS")
LIFT=globals().get("LIFT",0.3)
for o in meshes:
    for d in o.data.color_attributes["Light"].data:
        r,g,b,a=d.color; d.color=(LIFT+(1-LIFT)*r,LIFT+(1-LIFT)*g,LIFT+(1-LIFT)*b,a)
for a in arms: a.data.pose_position="POSE"
for o in hidden: o.hide_render=False
sc.world=prev_world
print("baked", [o.name for o in meshes])
