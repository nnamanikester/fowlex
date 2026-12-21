# Bakes the hero egg's colour into its vertex colours ("Light", exported as COLOR_0), in rest pose at
# frame 1: palette colour (from each face's swatch) × occlusion × the chick's feather gradient. The
# shell's speckles are the site's, in its shader: vertex colours are too coarse for them. Then the shell
# and cracks take a plain white "EggShell" material (the site gives it its speckles, subsurface look and
# rim) and the chick "BirdColour". Run after egg.py with: BAKE_SAMPLES = 64; FLOOR = 0.45
import bpy
sc = bpy.context.scene; sc.frame_set(1)
exec(open(BAKE_BIRDS).read().split("for a in arms: a.data.pose_position=\"POSE\"")[0]
     .replace("for o in meshes: o.data.materials[0]=white", ""), globals())
shell = bpy.data.materials.get("EggShell") or bpy.data.materials.new("EggShell")
shell.use_nodes = True
b = next(n for n in shell.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
b.inputs["Base Color"].default_value = (1, 1, 1, 1); b.inputs["Roughness"].default_value = 0.55
shells = [o for o in meshes if o.name.startswith(("EggCup", "EggPiece"))]
for o in meshes:
    if o not in shells: o.data.materials[0] = white

# One surface: the occlusion at a cut is wrong (its rays go straight into the cut), so every outside
# corner on a cut takes the average of the outside corners next to it that aren't on one, and the
# pieces' seams don't show before the cracks reach them.
egg_rgb = linear(HEX["egg"])
def key(o, vi): return tuple(round(c, 5) for c in o.matrix_world @ o.data.vertices[vi].co)
owners = {}
for o in shells:
    for v in o.data.vertices: owners.setdefault(key(o, v.index), set()).add(o.name)
on_cut = {k for k, names in owners.items() if len(names) > 1}
near = {}
for o in shells:
    me = o.data; light = me.color_attributes["Light"].data; uvl = me.uv_layers["UVMap"].data
    for p in me.polygons:
        if colour_of(*uvl[p.loop_indices[0]].uv) != egg_rgb: continue   # the outside only
        ks = [key(o, me.loops[li].vertex_index) for li in p.loop_indices]
        clean = [tuple(light[li].color) for li, k in zip(p.loop_indices, ks) if k not in on_cut]
        for li, k in zip(p.loop_indices, ks):
            if k not in on_cut: continue
            n = near.setdefault(k, {"cols": [], "corners": []})
            n["corners"].append((o.name, li)); n["cols"] += clean
for n in near.values():
    if not n["cols"]: continue
    avg = [sum(c[i] for c in n["cols"]) / len(n["cols"]) for i in range(3)]
    for name, li in n["corners"]: bpy.data.objects[name].data.color_attributes["Light"].data[li].color = (*avg, 1)
for o in shells: o.data.materials.clear(); o.data.materials.append(shell)

for a in arms: a.data.pose_position = "POSE"
print("egg baked", len(near), "corners on cuts")
