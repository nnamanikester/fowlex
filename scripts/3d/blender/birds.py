# The birds (public/3d/birds.glb), 9.9b detail pass: one family. A broiler (white), a laying hen (brown),
# a grower (the broiler's own mesh, smaller) and a day-old chick. Bodies are metaballs (body, breast,
# neck, head, tail) melted into one rounded form, then reduced to a few large facets; wings are shells
# that follow the body's curve; combs and wattles have volume; eyes are small dark spheres with a
# highlight; legs have three toes forward and one back. Each bird is skinned to a 9-bone rig (Root,
# Body, Neck, Head, Tail, Wing.L/R, Leg.L/R) and comes in three levels of detail (LOD0–2) on the same
# skeleton. Four clips at 24 fps, with anticipation and easing: Idle (2 s, loop), Peck (1.25 s), Walk
# (1 s, loop) and Flap (1.5 s). Feathers carry a gentle gradient (warmer back, lighter breast) in the
# vertex colours, under baked ambient occlusion. Builds into a scene called "Birds". Run with
# ATLAS_PATH set, then bake-birds.py and export-animated.py (docs/marketing-3d.md, "The birds").
import bpy, bmesh, math
from mathutils import Vector, Matrix, Euler
PAL=["charcoal","charcoal-mid","comb-red","cream","brand-teal","teal-light","laterite-deep","laterite","laterite-light","dust","litter","shavings","feed","leaf-dark","leaf","dry-grass","bark","zinc","zinc-shade","zinc-rust","block","block-light","timber","mesh","tarpaulin","broiler","layer-brown","beak","egg","bag-green","sky-noon","lamp"]
def uv(name):
    i=PAL.index(name); c=i%8; r=i//8
    return ((c+.5)/8, 1-(r+.5)/4)

sc=bpy.data.scenes.get("Birds") or bpy.data.scenes.new("Birds")
bpy.context.window.scene=sc
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
for o in [o for o in bpy.data.objects if not o.users_scene]: bpy.data.objects.remove(o)   # leftovers of earlier runs
for a in [a for a in bpy.data.armatures if a.users==0]: bpy.data.armatures.remove(a)
for a in [a for a in bpy.data.actions if a.name.split(".")[0] in ("Idle","Peck","Walk","Flap")]: bpy.data.actions.remove(a)
for m in [m for m in bpy.data.meshes if m.users==0]: bpy.data.meshes.remove(m)
for mb in [m for m in bpy.data.metaballs if m.users==0]: bpy.data.metaballs.remove(mb)
img=bpy.data.images.load(ATLAS_PATH, check_existing=True)
MAT=bpy.data.materials.get("Palette")
if not MAT:
    MAT=bpy.data.materials.new("Palette"); MAT.use_nodes=True; nt=MAT.node_tree
    bsdf=next(n for n in nt.nodes if n.type=="BSDF_PRINCIPLED"); tex=nt.nodes.new("ShaderNodeTexImage"); tex.image=img; tex.interpolation="Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

def link(o): sc.collection.objects.link(o); return o

def cell(color):
    """A stand-in material per palette colour: faces keep it through any reduction, unlike UVs."""
    m=bpy.data.materials.get("cell_"+color) or bpy.data.materials.new("cell_"+color)
    return m

def paint_all(me, color):
    uvl=me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    u=uv(color)
    for l in uvl.data: l.uv=u
    me.materials.clear(); me.materials.append(cell(color))

def evaluated_mesh(o, name):
    dg=bpy.context.evaluated_depsgraph_get(); ev=o.evaluated_get(dg)
    return bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)

def blob_mesh(name, elements, resolution=0.008):
    """Soft forms fused into one: each element an ellipsoid (half-axes = radius × size) or a capsule,
    fused by a voxel remesh and smoothed, so body, breast, neck and head melt into one rounded mesh."""
    bm=bmesh.new()
    for kind,co,r,size,rot in elements:
        if kind=="CAPSULE":   # a rod of length 2 × size[0] along its local x, rounded ends
            n=6; L=size[0]
            for k in range(n+1):
                g=bmesh.new(); bmesh.ops.create_uvsphere(g,u_segments=12,v_segments=8,radius=r)
                bmesh.ops.translate(g,vec=(-L+2*L*k/n,0,0),verts=g.verts)
                bmesh.ops.rotate(g,cent=(0,0,0),matrix=Euler(rot).to_matrix(),verts=g.verts)
                bmesh.ops.translate(g,vec=co,verts=g.verts)
                tmp=bpy.data.meshes.new("tmp"); g.to_mesh(tmp); g.free(); bm.from_mesh(tmp); bpy.data.meshes.remove(tmp)
            continue
        g=bmesh.new(); bmesh.ops.create_uvsphere(g,u_segments=20,v_segments=14,radius=1.0)
        bmesh.ops.scale(g,vec=(r*size[0],r*size[1],r*size[2]),verts=g.verts)
        bmesh.ops.rotate(g,cent=(0,0,0),matrix=Euler(rot).to_matrix(),verts=g.verts)
        bmesh.ops.translate(g,vec=co,verts=g.verts)
        tmp=bpy.data.meshes.new("tmp"); g.to_mesh(tmp); g.free(); bm.from_mesh(tmp); bpy.data.meshes.remove(tmp)
    me=bpy.data.meshes.new(name+"_raw"); bm.to_mesh(me); bm.free()
    o=link(bpy.data.objects.new(name+"_raw", me))
    rm=o.modifiers.new("Remesh","REMESH"); rm.mode="VOXEL"; rm.voxel_size=resolution; rm.adaptivity=0
    sm=o.modifiers.new("Smooth","SMOOTH"); sm.factor=0.9; sm.iterations=6
    bpy.context.view_layer.update()
    out=evaluated_mesh(o, name); bpy.data.objects.remove(o, do_unlink=True); bpy.data.meshes.remove(me)
    out.name=name; return out

def part(name, me, color):
    paint_all(me, color)
    return link(bpy.data.objects.new(name, me))

def finish(o):
    """Every face's UV from its colour slot, then the one palette material on everything."""
    me=o.data; uvl=me.uv_layers["UVMap"].data
    names=[m.name[5:] if m and m.name.startswith("cell_") else None for m in me.materials]
    for p in me.polygons:
        c=names[p.material_index] if p.material_index<len(names) else None
        if c is None: continue
        u=uv(c)
        for li in p.loop_indices: uvl[li].uv=u
    me.materials.clear(); me.materials.append(MAT)
    for p in me.polygons: p.material_index=0

def prim(kind, name, color, loc=(0,0,0), scale=(1,1,1), rot=(0,0,0), seg=8, rings=6, r1=0.5, r2=0.5, depth=1.0):
    bm=bmesh.new()
    if kind=="sphere": bmesh.ops.create_uvsphere(bm,u_segments=seg,v_segments=rings,radius=0.5)
    else: bmesh.ops.create_cone(bm,cap_ends=True,segments=seg,radius1=r1,radius2=r2,depth=depth)
    bmesh.ops.scale(bm,vec=scale,verts=bm.verts)
    bmesh.ops.rotate(bm,cent=(0,0,0),matrix=Euler(rot).to_matrix(),verts=bm.verts)
    bmesh.ops.translate(bm,vec=loc,verts=bm.verts)
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    return part(name, me, color)

def join(objs, name):
    with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.join()
    objs[0].name=name; objs[0].data.name=name; return objs[0]

def outward(o):
    """Every face wound to face out. Collapsing can flip a few; three.js, drawing a double-sided
    material, then turns their normals in and they render black."""
    bm=bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free(); o.data.update()

def decimate(o, target):
    tris=sum(len(p.vertices)-2 for p in o.data.polygons)
    if tris<=target: return o
    mod=o.modifiers.new("Decimate","DECIMATE"); mod.decimate_type="COLLAPSE"; mod.ratio=target/tris; mod.use_collapse_triangulate=True
    with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier=mod.name)
    o.data.validate(clean_customdata=False)
    outward(o)
    return o

# ---------------------------------------------------------------- the forms (metres, +y forward, +z up)
def adult_parts(prefix, feather, slim=1.0):
    """An adult hen's parts: a broiler stands about 0.4 m; slim < 1 for the leaner laying hen."""
    E=lambda co,r,s,rot=(0,0,0): ("ELLIPSOID",co,r,s,rot)
    body=blob_mesh(prefix+"_body",[
        E((0,0.0,0.215),0.2,(0.62*slim,0.95,0.62)),            # the body, long and deep
        E((0,0.075,0.20),0.15,(0.72*slim,0.65,0.7)),            # the breast, full and forward
        E((0,-0.11,0.25),0.11,(0.55*slim,0.8,0.65),(0.7,0,0)),  # the rump rising to the tail
        ("CAPSULE",(0,0.115,0.295),0.06,(0.06,0,0),(0,math.pi/2,0)),  # the neck
        E((0,0.13,0.355),0.075,(0.8,1.0,0.9)),                   # the head
        E((0,-0.165,0.33),0.09,(0.2,0.95,1.05),(-0.55,0,0)),    # the tail: a raised fan, thin side to side
    ])
    obj=decimate(part(prefix+"_Body", body, feather), 1600)   # reduce before weighting: fast, and the facets we want
    head=[]
    for k,(y,z,h) in enumerate(((0.105,0.41,0.03),(0.127,0.425,0.037),(0.149,0.418,0.031),(0.168,0.402,0.022))):  # the comb
        head.append(prim("sphere",f"{prefix}_comb{k}","comb-red",loc=(0,y,z),scale=(0.014,0.028,h*1.6),seg=6,rings=4))
    for sx in (1,-1): head.append(prim("sphere",f"{prefix}_wattle{sx}","comb-red",loc=(sx*0.008,0.188,0.318),scale=(0.016,0.02,0.036),seg=6,rings=4))
    head.append(prim("cone",prefix+"_beak","beak",loc=(0,0.205,0.355),rot=(-math.pi/2,0,0),r1=0.016,r2=0.002,depth=0.042,seg=5))
    for sx in (1,-1):
        head.append(prim("sphere",f"{prefix}_eye{sx}","charcoal",loc=(sx*0.04,0.163,0.37),scale=(0.017,0.017,0.017),seg=6,rings=4))
        head.append(prim("sphere",f"{prefix}_glint{sx}","cream",loc=(sx*0.046,0.169,0.376),scale=(0.006,0.006,0.006),seg=4,rings=3))
    body_obj=join([obj]+head, prefix+"_Body")
    wings=[]
    for sx,side in ((1,"L"),(-1,"R")):
        # a shell on the body's side, curved with it: a slice of a larger ellipsoid, tip down and back
        w=prim("sphere",f"{prefix}_Wing{side}",feather,loc=(sx*0.085*slim,-0.005,0.235),scale=(0.07*slim,0.27,0.17),rot=(0.22,sx*0.12,0),seg=10,rings=6)
        bm=bmesh.new(); bm.from_mesh(w.data)
        inner=[v for v in bm.verts if v.co.x*sx < 0.085*slim-0.012]
        for v in inner: v.co.x=sx*(abs(v.co.x)*0.4+0.06*slim)  # flatten the side that lies on the body
        bm.to_mesh(w.data); bm.free(); wings.append((w,"Wing."+side))
    legs=[]
    for sx,side in ((1,"L"),(-1,"R")):
        x=sx*0.045
        parts=[prim("cone",f"{prefix}_shank{side}","beak",loc=(x,0.005,0.07),r1=0.011,r2=0.015,depth=0.12,seg=6)]
        for k,a in enumerate((-0.45,0.0,0.45)):
            parts.append(prim("cone",f"{prefix}_toe{side}{k}","beak",loc=(x+math.sin(a)*0.028,0.005+math.cos(a)*0.028,0.006),rot=(-math.pi/2+0.05,0,-a),r1=0.006,r2=0.002,depth=0.06,seg=4))
        parts.append(prim("cone",f"{prefix}_backtoe{side}","beak",loc=(x,-0.018,0.006),rot=(math.pi/2-0.05,0,0),r1=0.005,r2=0.002,depth=0.03,seg=4))
        legs.append((join(parts,f"{prefix}_Leg{side}"),"Leg."+side))
    return body_obj, wings, legs

def chick_parts(prefix):
    E=lambda co,r,s,rot=(0,0,0): ("ELLIPSOID",co,r,s,rot)
    body=blob_mesh(prefix+"_body",[
        E((0,0,0.085),0.085,(0.9,1.05,0.85)),
        E((0,0.045,0.15),0.062,(0.9,0.95,0.95)),
        E((0,-0.07,0.1),0.04,(0.6,0.7,0.6),(-0.6,0,0)),
    ], resolution=0.006)
    obj=decimate(part(prefix+"_Body", body, "beak"), 900)
    head=[prim("cone",prefix+"_beak","feed",loc=(0,0.103,0.15),rot=(-math.pi/2,0,0),r1=0.009,r2=0.001,depth=0.022,seg=5)]
    for sx in (1,-1):
        head.append(prim("sphere",f"{prefix}_eye{sx}","charcoal",loc=(sx*0.032,0.082,0.165),scale=(0.013,0.013,0.013),seg=6,rings=4))
        head.append(prim("sphere",f"{prefix}_glint{sx}","cream",loc=(sx*0.037,0.087,0.17),scale=(0.004,0.004,0.004),seg=4,rings=3))
    body_obj=join([obj]+head, prefix+"_Body")
    wings=[(prim("sphere",f"{prefix}_Wing{side}","beak",loc=(sx*0.068,-0.005,0.09),scale=(0.03,0.08,0.055),rot=(0.25,0,0),seg=8,rings=5),"Wing."+side) for sx,side in ((1,"L"),(-1,"R"))]
    legs=[]
    for sx,side in ((1,"L"),(-1,"R")):
        x=sx*0.028
        parts=[prim("cone",f"{prefix}_shank{side}","feed",loc=(x,0.005,0.025),r1=0.006,r2=0.007,depth=0.05,seg=5)]
        for k,a in enumerate((-0.45,0.0,0.45)):
            parts.append(prim("cone",f"{prefix}_toe{side}{k}","feed",loc=(x+math.sin(a)*0.014,0.005+math.cos(a)*0.014,0.003),rot=(-math.pi/2+0.05,0,-a),r1=0.003,r2=0.001,depth=0.028,seg=3))
        legs.append((join(parts,f"{prefix}_Leg{side}"),"Leg."+side))
    return body_obj, wings, legs

# ---------------------------------------------------------------- the rig
def bones(chick):
    s=0.43 if chick else 1.0
    B={"Root":((0,0,0),(0,0,0.06),None),"Body":((0,-0.02,0.2),(0,0.1,0.22),"Root"),
       "Neck":((0,0.1,0.25),(0,0.13,0.33),"Body"),"Head":((0,0.13,0.33),(0,0.19,0.36),"Neck"),
       "Tail":((0,-0.1,0.25),(0,-0.19,0.33),"Body"),
       "Wing.L":((0.085,0.07,0.27),(0.1,-0.12,0.22),"Body"),"Wing.R":((-0.085,0.07,0.27),(-0.1,-0.12,0.22),"Body"),
       "Leg.L":((0.045,0,0.15),(0.045,0.01,0.01),"Root"),"Leg.R":((-0.045,0,0.15),(-0.045,0.01,0.01),"Root")}
    if chick:
        B={"Root":((0,0,0),(0,0,0.03),None),"Body":((0,-0.03,0.08),(0,0.04,0.09),"Root"),
           "Neck":((0,0.03,0.11),(0,0.04,0.13),"Body"),"Head":((0,0.04,0.13),(0,0.08,0.16),"Neck"),
           "Tail":((0,-0.05,0.09),(0,-0.09,0.11),"Body"),
           "Wing.L":((0.068,0.03,0.11),(0.07,-0.05,0.08),"Body"),"Wing.R":((-0.068,0.03,0.11),(-0.07,-0.05,0.08),"Body"),
           "Leg.L":((0.028,0,0.05),(0.028,0.005,0.005),"Root"),"Leg.R":((-0.028,0,0.05),(-0.028,0.005,0.005),"Root")}
    return B

def rig(name, chick):
    ad=bpy.data.armatures.new(name+"Rig"); arm=link(bpy.data.objects.new(name+"Rig", ad))
    bpy.context.view_layer.objects.active=arm
    bpy.ops.object.mode_set(mode="EDIT")
    for bn,(h,t,par) in bones(chick).items():
        b=ad.edit_bones.new(bn); b.head=h; b.tail=t
        if par: b.parent=ad.edit_bones[par]
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm

def skin(body, wings, legs, arm, name):
    """The body takes automatic weights on the trunk bones; wings and legs go wholly to their own bone."""
    with bpy.context.temp_override(active_object=arm, object=arm, selected_objects=[body,arm], selected_editable_objects=[body,arm]):
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    for bn in ("Wing.L","Wing.R","Leg.L","Leg.R"):
        g=body.vertex_groups.get(bn)
        if g: body.vertex_groups.remove(g)
    for o,bn in wings+legs:
        g=o.vertex_groups.new(name=bn); g.add([v.index for v in o.data.vertices],1.0,"REPLACE")
    bird=join([body]+[o for o,_ in wings+legs], name)
    outward(bird)
    # Small separate pieces (eyes, glints, comb lobes) can miss the automatic weights: give each such
    # vertex wholly to its nearest bone, so the eyes turn with the head.
    segs={b.name:(arm.matrix_world@b.head_local, arm.matrix_world@b.tail_local) for b in arm.data.bones}
    def dist(p,a,b):
        ab=b-a; t=max(0,min(1,(p-a).dot(ab)/max(ab.length_squared,1e-9))); return (p-(a+ab*t)).length
    for v in bird.data.vertices:
        if any(g.weight>0.01 for g in v.groups): continue
        p=bird.matrix_world@v.co
        bn=min((n for n in segs if n not in ("Root",)), key=lambda n: dist(p,*segs[n]))
        (bird.vertex_groups.get(bn) or bird.vertex_groups.new(name=bn)).add([v.index],1.0,"REPLACE")
    bird.parent=arm
    if not any(m.type=="ARMATURE" for m in bird.modifiers):
        m=bird.modifiers.new("Armature","ARMATURE"); m.object=arm
    for p in bird.data.polygons: p.use_smooth=False
    return bird

def tint(bird, back, breast):
    """The feathers' gradient: warmer and darker on the back, lighter on the breast (vertex colour 'Tint')."""
    me=bird.data; ca=me.color_attributes.get("Tint") or me.color_attributes.new("Tint","BYTE_COLOR","CORNER")
    zs=[v.co.z for v in me.vertices]; top=max(zs); low=min(zs)
    slot=[m.name[5:] if m else "" for m in me.materials]
    face_of=[0]*len(me.loops)
    for p in me.polygons:
        for li in p.loop_indices: face_of[li]=p.material_index
    for l_i,l in enumerate(me.loops):
        co=me.vertices[l.vertex_index].co
        t=min(max((co.z-low)/(top-low+1e-6),0),1)
        front=min(max((co.y+0.05)/0.2,0),1)
        is_feather=slot[face_of[l_i]] in FEATHERS
        w=(t*0.8+0.2)*(1-front*0.6) if is_feather else 0
        c=[breast[i]+(back[i]-breast[i])*w for i in range(3)] if is_feather else [1,1,1]
        ca.data[l_i].color=(*c,1)

FEATHERS={"broiler","layer-brown","beak"}

def lods(bird, targets):
    """LOD0 is the bird; LOD1 and LOD2 are reduced copies on the same skeleton."""
    copies=[]
    for k,t in enumerate(targets[1:], start=1):
        c=bird.copy(); c.data=bird.data.copy(); link(c); c.name=bird.name.replace("_LOD0","")+f"_LOD{k}"; c.data.name=c.name
        c.parent=bird.parent; copies.append((c,t))
    out=[decimate(bird, targets[0])]+[decimate(c,t) for c,t in copies]
    for o in out: finish(o)
    return out

# ---------------------------------------------------------------- the clips
def key(pb, f, rot=None, loc=None, scl=None):
    pb.rotation_mode="XYZ"
    if rot is not None: pb.rotation_euler=rot; pb.keyframe_insert("rotation_euler",frame=f)
    if loc is not None: pb.location=loc; pb.keyframe_insert("location",frame=f)
    if scl is not None: pb.scale=scl; pb.keyframe_insert("scale",frame=f)

def clip(arm, name, build):
    arm.animation_data_create(); act=bpy.data.actions.new(name); arm.animation_data.action=act
    for pb in arm.pose.bones: pb.rotation_mode="XYZ"; pb.rotation_euler=(0,0,0); pb.location=(0,0,0); pb.scale=(1,1,1)
    build(arm.pose.bones)
    tr=arm.animation_data.nla_tracks.new(); tr.name=name; tr.strips.new(name,1,act); arm.animation_data.action=None

def idle(b):   # 2 s loop: breathing, a look round, the tail settling
    for f,(nk,hd,tl,br) in ((1,(0,0,0,1)),(13,(-0.06,0.38,0.06,1.02)),(22,(-0.06,0.38,0.06,1.02)),(31,(0.02,-0.3,-0.02,1.0)),(40,(0.02,-0.3,-0.02,1.01)),(49,(0,0,0,1))):
        key(b["Neck"],f,rot=(nk,0,0)); key(b["Head"],f,rot=(0,0,hd)); key(b["Tail"],f,rot=(tl,0,0)); key(b["Body"],f,scl=(1,br,1))
def peck(b):   # 1.25 s: a small rise (anticipation), a quick strike forward and down, a pause, back up
    for f,(nk,hd,bd) in ((1,(0,0,0)),(6,(0.15,0.1,0.03)),(10,(-0.95,-0.55,-0.28)),(13,(-1.0,-0.6,-0.3)),(16,(-0.9,-0.5,-0.27)),(24,(-0.1,-0.05,-0.04)),(31,(0,0,0))):
        key(b["Neck"],f,rot=(nk,0,0)); key(b["Head"],f,rot=(hd,0,0)); key(b["Body"],f,rot=(bd,0,0))
def walk(b):   # 1 s loop: legs, a bob, the head held still then thrust forward
    for f,(l,r,bob,hd,roll) in ((1,(0.45,-0.45,0,0.02,0.05)),(7,(0,0,0.012,-0.015,0)),(13,(-0.45,0.45,0,0.02,-0.05)),(19,(0,0,0.012,-0.015,0)),(25,(0.45,-0.45,0,0.02,0.05))):
        key(b["Leg.L"],f,rot=(l,0,0)); key(b["Leg.R"],f,rot=(r,0,0))
        key(b["Body"],f,loc=(0,bob,0),rot=(0,0,roll)); key(b["Head"],f,loc=(0,hd,0))
        key(b["Wing.L"],f,rot=(0,0,0.04+abs(l)*0.06)); key(b["Wing.R"],f,rot=(0,0,-0.04-abs(l)*0.06))
def flap(b):   # 1.5 s: a crouch (anticipation), two beats with the body lifting, a fold and a settle
    for f,(wing,bd,lift,crouch) in ((1,(0,0,0,0)),(6,(0.15,0.12,0,-0.015)),(11,(-1.3,-0.08,0.02,0)),(15,(0.35,0.1,0.03,0)),(19,(-1.2,-0.06,0.025,0)),(24,(0.3,0.05,0.01,0)),(30,(-0.15,0,0,-0.006)),(37,(0,0,0,0))):
        key(b["Wing.L"],f,rot=(0,wing*0.35,-wing)); key(b["Wing.R"],f,rot=(0,-wing*0.35,wing))
        key(b["Body"],f,rot=(bd,0,0),loc=(0,lift,0)); key(b["Root"],f,loc=(0,0,crouch))
        key(b["Neck"],f,rot=(-bd*1.5,0,0))

# ---------------------------------------------------------------- build the family
FAMILY=[  # name, parts, tints (back, breast), LOD targets, rig scale, x on the stage
    ("Broiler", lambda: adult_parts("Broiler","broiler",1.0), ((0.92,0.86,0.78),(1,1,1)), (1500,450,120), 1.0, 0.2),
    ("Layer",   lambda: adult_parts("Layer","layer-brown",0.9), ((0.78,0.62,0.5),(1.08,1.0,0.94)), (1500,450,120), 0.9, 0.7),
    ("Chick",   lambda: chick_parts("Chick"), ((0.92,0.84,0.7),(1.05,1.05,1.0)), (1000,300,100), 1.0, -0.7),
]
made={}
for name,build,(back,breast),targets,scale,x in FAMILY:
    body,wings,legs=build()
    arm=rig(name, name=="Chick")
    bird=skin(body,wings,legs,arm,name+"_LOD0")
    tint(bird, back, breast)
    lod=lods(bird, targets)
    for c,fn in (("Idle",idle),("Peck",peck),("Walk",walk),("Flap",flap)): clip(arm,c,fn)
    arm.scale=(scale,)*3; arm.location.x=x
    made[name]=(arm,lod)
# The grower: the broiler's own meshes on a rig of its own, 0.65 of the size, so the family is one shape.
src_arm,src_lods=made["Broiler"]
g_arm=src_arm.copy(); g_arm.data=src_arm.data; link(g_arm); g_arm.name="GrowerRig"; g_arm.animation_data_clear()
g_arm.animation_data_create()
for tr in src_arm.animation_data.nla_tracks:
    t=g_arm.animation_data.nla_tracks.new(); t.name=tr.name; t.strips.new(tr.name,1,tr.strips[0].action)
for o in src_lods:
    c=bpy.data.objects.new(o.name.replace("Broiler","Grower"), o.data); link(c); c.parent=g_arm
    m=c.modifiers.new("Armature","ARMATURE"); m.object=g_arm   # vertex groups live on the shared mesh
g_arm.scale=(0.65,)*3; g_arm.location.x=-0.25
made["Grower"]=(g_arm,[o for o in sc.objects if o.name.startswith("Grower_")])
# LOD1 and LOD2 off to the side for review; the site picks one per bird by distance.
sc.frame_start=1; sc.frame_end=49; sc.render.fps=24
for name,(arm,lod) in made.items():
    print(name, [(o.name, sum(len(p.vertices)-2 for p in o.data.polygons)) for o in lod])
