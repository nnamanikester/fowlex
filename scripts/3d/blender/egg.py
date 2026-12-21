# The hero egg (public/3d/egg.glb), 9.9b part D: the centrepiece. A brown egg (6 cm), pre-fractured
# along its real crack pattern: a cup, and a cap of four pieces split by a zigzag ring and four seams
# that run up to the top. The shell has thickness, a white membrane inside and on its broken edges,
# and fine speckles. The cracks are thin branching ribbons on the shell; each corner carries _CRACKT,
# the moment it appears (0-1), so the site reveals them by progress (src/lib/3d/hatch.ts). They live
# on the piece they belong to and leave with it.
#
# One clip, "Hatch" (24 fps, 168 frames, 7 s): three wobbles, each one cracking further (to f46); the
# chick's head pushes the cap up (f48-62); the pieces break off in a rigid-body simulation (baked to
# keyframes) and fall, bounce and settle on the litter (f62-110); the chick rises and unfolds
# (f62-96), hops out (f96-112), shakes (f112-130), blinks and looks round (f130-168). A check at the
# end measures the chick against the shell at every other frame and reports any vertex in its wall.
#
# Builds the scene "Egg". Run with ATLAS_PATH and BIRDS (path to birds.py, whose chick it uses):
#   exec(open("/path/to/scripts/3d/blender/egg.py").read())
# then bake-egg.py and export-animated.py (docs/marketing-3d.md, "The hero egg").
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, noise

# ---------------------------------------------------------------- the chick, from birds.py's own parts
_src = open(BIRDS).read()
exec(_src[:_src.index("# ---------------------------------------------------------------- build the family")], globals())
sc = bpy.data.scenes.get("Egg") or bpy.data.scenes.new("Egg")
bpy.context.window.scene = sc
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
for a in [a for a in bpy.data.actions if a.name.startswith(("Hatch", "Egg"))]: bpy.data.actions.remove(a)
if sc.rigidbody_world: bpy.ops.rigidbody.world_remove()
random.seed(9)

FPS = 24; END = 168; RELEASE = 62
H = 0.06; R = 0.022; CUT = 0.62 * H; WALL = 0.0007
IMPACT = 0.7          # where the first crack starts, round the ring (radians)
SECTORS = 4

def profile(t):
    """The egg's radius at height fraction t: fuller below, pointed above."""
    t = min(max(t, 0.0), 1.0)
    return R * math.sin(math.pi * t) ** (0.5 if t < 0.5 else 0.72) * (1.04 if t < 0.5 else 1.0)

def ring_z(a):
    """The zigzag the cap breaks along, by angle round the egg."""
    return CUT + 0.0035 * math.sin(7 * a + 0.4) + 0.0015 * math.sin(17 * a)

def surface(a, z, out=0.0):
    r = profile(z / H) + out
    return Vector((r * math.cos(a), r * math.sin(a), z))

def sector(a):
    return int(((a - IMPACT) % math.tau) / (math.tau / SECTORS))

def from_impact(a):
    d = (a - IMPACT) % math.tau
    return min(d, math.tau - d) / math.pi

# ---------------------------------------------------------------- the shell, pre-fractured
SEG = 40; RC = 13; RCAP = 9    # columns round the egg; rows in the cup and in the cap
def col(k): return IMPACT + math.tau * k / SEG

def shell_pieces():
    """The egg's surface as quads (angle, height), cut exactly along the crack lines: the cup's rows
    rise to the zigzag ring, the cap's from the ring to the top, and the four cap pieces part along
    meridians (every SEG/4 columns). Returns {-1: cup quads, 0-3: each piece's quads}."""
    groups = {}
    cup_z = lambda a, i: ring_z(a) * i / RC
    cap_z = lambda a, j: ring_z(a) + (H - ring_z(a)) * j / RCAP
    for k in range(SEG):
        a0, a1 = col(k), col(k + 1)
        for i in range(RC):
            groups.setdefault(-1, []).append([(a0, cup_z(a0, i)), (a1, cup_z(a1, i)), (a1, cup_z(a1, i + 1)), (a0, cup_z(a0, i + 1))])
        s = k // (SEG // SECTORS)
        for j in range(RCAP):
            groups.setdefault(s, []).append([(a0, cap_z(a0, j)), (a1, cap_z(a1, j)), (a1, cap_z(a1, j + 1)), (a0, cap_z(a0, j + 1))])
    return groups

def build_shell(name, quads):
    bm = bmesh.new(); bm.loops.layers.uv.new("UVMap"); cache = {}
    def vert(a, z):
        if z <= 1e-6: key = ("bottom",)
        elif z >= H - 1e-6: key = ("top",)
        else: key = (round(a % math.tau, 6), round(z, 6))
        if key not in cache:
            p = surface(a, z) if len(key) == 2 else Vector((0, 0, min(max(z, 0), H)))
            cache[key] = bm.verts.new(p)
        return cache[key]
    for q in quads:
        vs = []
        for a, z in q:
            v = vert(a, z)
            if v not in vs: vs.append(v)
        if len(vs) >= 3:
            try: bm.faces.new(vs)
            except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(cell("egg")); me.materials.append(cell("cream"))
    o = link(bpy.data.objects.new(name, me))
    for p in me.polygons: p.use_smooth = True
    sol = o.modifiers.new("Wall", "SOLIDIFY"); sol.thickness = WALL; sol.offset = -1
    sol.material_offset = 1; sol.material_offset_rim = 1; sol.use_rim = True
    with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier=sol.name)
    return o

def true_normals(o):
    """The egg's own surface normal on every outside corner: every piece then shades exactly as its
    neighbours do, and the cuts between them don't show until they open."""
    me = o.data; outside = [m.name == "cell_egg" for m in me.materials]
    normals = []
    for p in me.polygons:
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if outside[p.material_index] and 1e-5 < co.z < H - 1e-5:
                a = math.atan2(co.y, co.x); dz = 1e-4
                drdz = (profile((co.z + dz) / H) - profile((co.z - dz) / H)) / (2 * dz)
                normals.append(Vector((math.cos(a), math.sin(a), -drdz)).normalized())
            elif outside[p.material_index]:
                normals.append(Vector((0, 0, 1 if co.z > H / 2 else -1)))
            else:
                normals.append(p.normal.copy())
    me.normals_split_custom_set(normals)

# ---------------------------------------------------------------- the cracks
def crack_graph():
    """Polylines on the shell: [(owner, [(a, z, t), ...])], owner -1 the cup. Times grow from the impact."""
    lines = []
    lines.append((-1, [(col(k), ring_z(col(k)), from_impact(col(k))) for k in range(SEG + 1)]))   # the ring, on the cut
    for s in range(SECTORS):                                    # the seams, on the pieces' edges, up to the top
        a = col(s * SEG // SECTORS); t0 = from_impact(a)
        lines.append((s, [(a, ring_z(a) + (H * 0.985 - ring_z(a)) * k / 13, t0 + 0.45 * k / 13) for k in range(14)]))
    rs = random.Random(4)
    for b in range(7):                                          # hairlines that never break off
        a = IMPACT + rs.uniform(0, math.tau); zz = ring_z(a); t0 = from_impact(a)
        down = rs.random() < 0.6; pts = []; aa = a
        for k in range(6):
            pts.append((aa, zz, t0 + 0.06 * k))
            aa += rs.uniform(-0.12, 0.12); zz += (-1 if down else 1) * rs.uniform(0.0015, 0.003)
        lines.append((-1 if down else sector(a), pts))
    tmax = max(t for _, pts in lines for _, _, t in pts)
    return [(o, [(a, z, t / tmax) for a, z, t in pts]) for o, pts in lines]

def add_cracks(obj, lines, width=0.00045):
    """Crack ribbons into obj (slot 'charcoal-mid'), _CRACKT on every corner (-1 the outside, -2 the
    inside and cut edges, 0-1 on the cracks)."""
    me = obj.data
    if "charcoal-mid" not in [m.name[5:] for m in me.materials]: me.materials.append(cell("charcoal-mid"))
    slot = [m.name[5:] for m in me.materials].index("charcoal-mid")
    bm = bmesh.new(); bm.from_mesh(me)
    tl = bm.loops.layers.float.get("_CRACKT") or bm.loops.layers.float.new("_CRACKT")
    cream = [m.name for m in me.materials].index("cell_cream")
    for f in bm.faces:   # -1 the outside, -2 the inside and the cut edges (no rim light on those)
        for l in f.loops: l[tl] = -2.0 if f.material_index == cream else -1.0
    for _, pts in lines:
        P = [surface(a, z, out=0.00025) for a, z, _ in pts]
        for i in range(len(P) - 1):
            a, b = P[i], P[i + 1]
            if (b - a).length < 1e-7: continue
            d = (b - a).normalized()
            n = Vector((a.x, a.y, 0)).normalized() if (abs(a.x) + abs(a.y)) > 1e-7 else Vector((0, 0, 1))
            side = d.cross(n).normalized() * width * (1.0 - 0.4 * (i / len(P)))
            vs = [bm.verts.new(a - side), bm.verts.new(b - side), bm.verts.new(b + side), bm.verts.new(a + side)]
            f = bm.faces.new(vs); f.material_index = slot; f.smooth = False
            for l, t in zip(f.loops, (pts[i][2], pts[i + 1][2], pts[i + 1][2], pts[i][2])): l[tl] = t
            f.normal_update()
            if f.normal.dot(n) < 0: f.normal_flip()
    bm.to_mesh(me); bm.free()

# ---------------------------------------------------------------- the scene
groups = shell_pieces()
cup = build_shell("EggCup", groups[-1])
pieces = [build_shell(f"EggPiece{s}", groups[s]) for s in range(SECTORS)]
lines = crack_graph()
add_cracks(cup, [l for l in lines if l[0] == -1])
for s, p in enumerate(pieces): add_cracks(p, [l for l in lines if l[0] == s])
for o in pieces + [cup]: true_normals(o)

g = bpy.data.meshes.new("Floor"); g.from_pydata([(-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0)], [], [(0, 1, 2, 3)])
floor = link(bpy.data.objects.new("Floor", g))   # litter to land on (not exported: the site has its own)

# the chick: birds.py's own, one level of detail, with a blink on its eyes
body, wings, legs = chick_parts("HatchChick")
arm = rig("HatchChick", True)
chick = skin(body, wings, legs, arm, "EggChick")
tint(chick, (0.92, 0.84, 0.7), (1.05, 1.05, 1.0))
decimate(chick, 1000)
eye_faces = [p.index for p in chick.data.polygons if chick.data.materials[p.material_index].name in ("cell_charcoal", "cell_cream")]
finish(chick)
chick.shape_key_add(name="Basis"); blink = chick.shape_key_add(name="Blink", from_mix=False)
eye_verts = {v for i in eye_faces for v in chick.data.polygons[i].vertices}
for side in (1, -1):
    vs = [i for i in eye_verts if chick.data.vertices[i].co.x * side > 0]
    if not vs: continue
    c = sum((chick.data.vertices[i].co for i in vs), Vector()) / len(vs)
    for i in vs:
        co = chick.data.vertices[i].co
        blink.data[i].co = Vector((co.x, co.y, c.z + (co.z - c.z) * 0.08))

# ---------------------------------------------------------------- the shell's motion
def smooth(t): t = min(max(t, 0), 1); return t * t * (3 - 2 * t)
def wobble(f):
    """The egg rocking on its base before each crack: three bursts, each a little stronger."""
    for start, amp in ((6, 0.07), (22, 0.09), (38, 0.12)):
        if start <= f <= start + 9:
            u = (f - start) / 9
            return amp * math.sin(u * math.pi * 3) * (1 - u), 0.5 * amp * math.sin(u * math.pi * 2)
    return 0.0, 0.0
def egg_matrix(f):
    rx, ry = wobble(f)
    return Matrix.Rotation(rx, 4, "X") @ Matrix.Rotation(ry, 4, "Y")
def key_matrix(o, f, m):
    o.matrix_world = m
    o.keyframe_insert("location", frame=f); o.keyframe_insert("rotation_euler", frame=f)

for o in pieces:   # origins at each piece's middle, so the simulation spins them about themselves
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
base = {o.name: o.matrix_world.copy() for o in pieces + [cup]}
for f in range(1, RELEASE + 1):
    E = egg_matrix(f)
    key_matrix(cup, f, E @ base["EggCup"])
    u = smooth((f - 48) / 14)                 # the head pushing up under the cap
    burst = smooth((f - 59) / 3)              # then a sharp shove as it gives
    for o in pieces:
        c = base[o.name].translation
        out = Vector((c.x, c.y, 0)).normalized() if (abs(c.x) + abs(c.y)) > 1e-7 else Vector((1, 0, 0))
        lift = Matrix.Translation(Vector((0, 0, 0.004 * u + 0.006 * burst)) + out * (0.0015 * u + 0.004 * burst))
        tilt = Matrix.Translation(c) @ Matrix.Rotation(0.25 * burst, 4, out.cross(Vector((0, 0, 1))).normalized()) @ Matrix.Translation(-c)
        key_matrix(o, f, E @ lift @ tilt @ base[o.name])
key_matrix(cup, RELEASE + 1, base["EggCup"])

# the simulation: small things need small margins and fine steps
bpy.ops.rigidbody.world_add()
rw = sc.rigidbody_world; rw.substeps_per_frame = 40; rw.solver_iterations = 30
rw.point_cache.frame_start = 1; rw.point_cache.frame_end = END
def rigid(o, kind, shape, mass=0.002):
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.rigidbody.object_add(type=kind)
    rb = o.rigid_body; rb.collision_shape = shape; rb.collision_margin = 0.0002
    rb.friction = 0.7; rb.restitution = 0.35; rb.mass = mass
    rb.linear_damping = 0.15; rb.angular_damping = 0.25
    return rb
rigid(floor, "PASSIVE", "BOX")
rigid(cup, "PASSIVE", "MESH").kinematic = True
for o in pieces:
    rb = rigid(o, "ACTIVE", "CONVEX_HULL")
    rb.kinematic = True; rb.keyframe_insert("kinematic", frame=RELEASE)
    rb.kinematic = False; rb.keyframe_insert("kinematic", frame=RELEASE + 1)
sc.frame_start = 1; sc.frame_end = END; sc.render.fps = FPS
# Baked by hand (the operator needs a window): step through every frame, record each piece, then key it.
track = {o.name: [] for o in pieces}
for f in range(1, END + 1):
    sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in pieces: track[o.name].append(o.evaluated_get(dg).matrix_world.copy())
for o in pieces + [cup, floor]:
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.rigidbody.object_remove()
bpy.ops.rigidbody.world_remove()
for o in pieces:
    o.animation_data_clear()
    for f, m in enumerate(track[o.name], start=1): key_matrix(o, f, m)

# ---------------------------------------------------------------- the chick's motion
S_IN, S_OUT = 0.15, 0.21                 # curled inside; standing, about the egg's own height
SIDE = Vector((0.8, -0.6, 0))             # the landing side: the camera's right, a little toward it
RIM = SIDE * 0.0185 + Vector((0, 0, CUT + 0.0045))   # perched on the rim on that side
LAND = Vector((0.052, -0.04, 0))          # where it lands: beside the egg, clear of the pieces
def chick_state(f):
    """(location, scale) of the chick's rig at frame f: it never grows until it's on the rim, and it
    always stands on something (the cup's floor, the rim, the litter)."""
    if f <= 48: return Vector((0, 0, 0.0035)), S_IN
    if f <= RELEASE:   # rises exactly as far as the cap is lifted, so the head stays under it
        u = smooth((f - 48) / 14); b = smooth((f - 59) / 3)
        return Vector((0, 0, 0.0035 + 0.004 * u + 0.006 * b)), S_IN
    if f <= 82:        # climbs up and onto the rim: up first, then across
        u = smooth((f - RELEASE) / 20); w = smooth((f - RELEASE - 10) / 10)
        start = Vector((0, 0, 0.0135))
        return Vector((RIM.x * w, RIM.y * w, start.z + (RIM.z - start.z) * u)), S_IN
    if f <= 96:        # unfolds on the rim
        return RIM.copy(), S_IN + (S_OUT - S_IN) * smooth((f - 82) / 14)
    if f <= 112:       # hops down beside the egg
        u = smooth((f - 96) / 16)
        p = RIM.lerp(LAND, u); p.z += math.sin(u * math.pi) * 0.01
        return p, S_OUT
    return LAND.copy(), S_OUT

arm.animation_data_create(); arm.animation_data.action = bpy.data.actions.new("HatchChick")
pb = arm.pose.bones
for b in pb: b.rotation_mode = "XYZ"
for f in range(1, END + 1, 2):
    loc, s = chick_state(f)
    arm.location = loc; arm.scale = (s, s, s); arm.rotation_euler = (0, 0, math.pi)   # faces -y: the camera
    for path in ("location", "scale", "rotation_euler"): arm.keyframe_insert(path, frame=f)
    neck = 0.0; head = (0.0, 0.0, 0.0); roll = 0.0; wing = 0.0
    if f <= 46: neck, head = 0.55, (0.6, 0, 0)                                   # curled, head down
    elif f <= RELEASE: u = smooth((f - 46) / 16); neck, head = 0.55 - 0.85 * u, (0.6 - 0.9 * u, 0, 0)  # up into the cap
    elif f <= 96: u = smooth((f - RELEASE) / 34); neck, head = -0.3 + 0.3 * u, (-0.3 + 0.3 * u, 0, 0)
    elif 112 <= f <= 130:                                                         # the shake: quick, damped
        u = (f - 112) / 18; roll = 0.32 * math.sin(u * math.pi * 6) * (1 - u); wing = 0.25 * abs(math.sin(u * math.pi * 6)) * (1 - u)
    elif f > 130:                                                                 # looks left, then right
        if 138 <= f <= 152: head = (0, 0, 0.55 * smooth((f - 138) / 5) * (1 - smooth((f - 148) / 4)))
        if 154 <= f: head = (0, 0, -0.55 * smooth((f - 154) / 5))
    pb["Neck"].rotation_euler = (neck, 0, 0); pb["Head"].rotation_euler = head
    pb["Body"].rotation_euler = (0, roll, 0)
    pb["Wing.L"].rotation_euler = (0, 0, wing); pb["Wing.R"].rotation_euler = (0, 0, -wing)
    for n in ("Neck", "Head", "Body", "Wing.L", "Wing.R"): pb[n].keyframe_insert("rotation_euler", frame=f)
kb = chick.data.shape_keys; kb.animation_data_create(); kb.animation_data.action = bpy.data.actions.new("HatchBlink")
for f, v in ((1, 0), (134, 0), (136, 1), (138, 0), (149, 0), (151, 1), (153, 0), (END, 0)):
    blink.value = v; blink.keyframe_insert("value", frame=f)

def to_nla(idblock):
    """Every animated thing on an NLA track named Hatch, so the glTF has one clip."""
    ad = idblock.animation_data
    if not ad or not ad.action: return
    act = ad.action; tr = ad.nla_tracks.new(); tr.name = "Hatch"; tr.strips.new("Hatch", 1, act); ad.action = None
for o in pieces + [cup, arm]: to_nla(o)
to_nla(chick.data.shape_keys)

# ---------------------------------------------------------------- the clip check
def in_wall(p):
    """Is p inside the cup's wall (between its inner and outer surface, below where it broke)?"""
    if p.z <= 0 or p.z >= H: return False
    a = math.atan2(p.y, p.x)
    if p.z > ring_z(a): return False
    r = math.hypot(p.x, p.y); outer = profile(p.z / H)
    return outer - WALL - 0.0004 < r < outer + 0.0004
def cap_lift(f):
    return 0.004 * smooth((f - 48) / 14) + 0.006 * smooth((f - 59) / 3)
def under_cap_but_out(p, f):
    """Before the cap goes: anything above the ring and outside the shell's inner surface, the cap
    measured where the head has lifted it to."""
    q = Vector((p.x, p.y, p.z - cap_lift(f)))
    return q.z > ring_z(math.atan2(q.y, q.x)) and math.hypot(q.x, q.y) > profile(q.z / H) - WALL - 0.0004
clips = []
for f in range(1, END + 1, 2):
    sc.frame_set(f); dg = bpy.context.evaluated_depsgraph_get()
    ev = chick.evaluated_get(dg); me = ev.to_mesh(); mw = ev.matrix_world
    pts = [mw @ v.co for v in me.vertices]
    n = sum(1 for p in pts if in_wall(p))
    if f < RELEASE: n += sum(1 for p in pts if under_cap_but_out(p, f))
    ev.to_mesh_clear()
    if n: clips.append((f, n))
sc.frame_set(1)
bpy.data.objects.remove(floor, do_unlink=True)   # only the simulation needed it

for o in pieces + [cup]: finish(o)   # every face's UV from its colour slot (the bake reads colours from it)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in sc.objects if o.type == "MESH")
print("egg built:", [o.name for o in pieces + [cup, chick]], "triangles", tris, "clipping frames", clips or "none")
