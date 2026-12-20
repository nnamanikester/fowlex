# The 9.9 birds (public/3d/birds.glb): chick, grower, white broiler and brown layer, low-poly on the
# palette atlas, each on a 9-bone rig (root, body, neck, head, tail, two legs, two wings) with three
# clips: Idle (2 s loop), Peck (1 s), Walk (1 s loop). Builds into a scene called "Birds". Run with
# ATLAS_PATH set, after farm-kit.py has made the "Palette" material (or it makes it).
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, Euler
random.seed(11)
PAL=["charcoal","charcoal-mid","comb-red","cream","brand-teal","teal-light","laterite-deep","laterite","laterite-light","dust","litter","shavings","feed","leaf-dark","leaf","dry-grass","bark","zinc","zinc-shade","zinc-rust","block","block-light","timber","mesh","tarpaulin","broiler","layer-brown","beak","egg","bag-green","sky-noon","lamp"]
def uv(name):
    i=PAL.index(name); c=i%8; r=i//8
    return ((c+.5)/8, 1-(r+.5)/4)
sc=bpy.data.scenes.get("Birds") or bpy.data.scenes.new("Birds")
bpy.context.window.scene=sc
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
for a in [a for a in bpy.data.actions if a.name.startswith(("Idle","Peck","Walk"))]: bpy.data.actions.remove(a)
mat=bpy.data.materials.get("Palette")
if not mat:
    img=bpy.data.images.load(ATLAS_PATH, check_existing=True)
    mat=bpy.data.materials.new("Palette"); mat.use_nodes=True; nt=mat.node_tree
    bsdf=next(n for n in nt.nodes if n.type=="BSDF_PRINCIPLED"); tex=nt.nodes.new("ShaderNodeTexImage"); tex.image=img; tex.interpolation="Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

class Part:
    """Mesh parts, each tagged with the bone that moves it (rigid skinning: low-poly, flat-shaded)."""
    def __init__(s): s.bm=bmesh.new(); s.uvl=s.bm.loops.layers.uv.new("UVMap"); s.dl=s.bm.verts.layers.int.new("bone"); s.bones=[]
    def _add(s, vs, color, bone):
        if bone not in s.bones: s.bones.append(bone)
        bi=s.bones.index(bone); u=uv(color)
        for v in vs: v[s.dl]=bi
        for f in {f for v in vs for f in v.link_faces}:
            for l in f.loops: l[s.uvl].uv=u
    def blob(s, seg, rings, size, loc, color, bone, rot=(0,0,0), taper=None, jitter=0.0):
        vs=bmesh.ops.create_uvsphere(s.bm,u_segments=seg,v_segments=rings,radius=0.5)["verts"]
        for v in vs:
            if taper: v.co.x*= 1+taper*v.co.y  # narrower toward -y
            v.co+=Vector((random.uniform(-1,1),random.uniform(-1,1),random.uniform(-1,1)))*jitter
        bmesh.ops.scale(s.bm,vec=size,verts=vs)
        bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Euler(rot).to_matrix(),verts=vs)
        bmesh.ops.translate(s.bm,vec=loc,verts=vs); s._add(vs,color,bone)
    def cone(s, r1, r2, depth, loc, color, bone, rot=(0,0,0), seg=5):
        vs=bmesh.ops.create_cone(s.bm,cap_ends=True,segments=seg,radius1=r1,radius2=r2,depth=depth)["verts"]
        bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Euler(rot).to_matrix(),verts=vs)
        bmesh.ops.translate(s.bm,vec=loc,verts=vs); s._add(vs,color,bone)
    def box(s, size, loc, color, bone, rot=(0,0,0)):
        vs=bmesh.ops.create_cube(s.bm,size=1)["verts"]; bmesh.ops.scale(s.bm,vec=size,verts=vs)
        bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Euler(rot).to_matrix(),verts=vs)
        bmesh.ops.translate(s.bm,vec=loc,verts=vs); s._add(vs,color,bone)

# Bones in the adult's proportions (metres, +y forward, +z up): an adult broiler stands about 0.4 m.
BONES={  # name: (head, tail, parent)
 "Root":((0,0,0),(0,0,0.08),None),
 "Body":((0,-0.02,0.2),(0,0.1,0.22),"Root"),
 "Neck":((0,0.1,0.24),(0,0.14,0.33),"Body"),
 "Head":((0,0.14,0.33),(0,0.2,0.36),"Neck"),
 "Tail":((0,-0.1,0.24),(0,-0.17,0.32),"Body"),
 "Leg.L":((0.05,0,0.14),(0.05,0.01,0.01),"Root"),
 "Leg.R":((-0.05,0,0.14),(-0.05,0.01,0.01),"Root"),
 "Wing.L":((0.09,0.06,0.24),(0.1,-0.1,0.22),"Body"),
 "Wing.R":((-0.09,0.06,0.24),(-0.1,-0.1,0.22),"Body"),
}

def bird(name, feather, scale, comb=True, chick=False, x=0.0):
    p=Part(); F=feather
    if chick:
        p.blob(8,6,(0.17,0.2,0.16),(0,0,0.19),F,"Body",jitter=0.006)
        p.blob(7,5,(0.13,0.13,0.13),(0,0.075,0.27),F,"Head",jitter=0.004)
        p.cone(0.02,0.0,0.05,(0,0.155,0.27),"beak","Head",rot=(-math.pi/2,0,0),seg=4)
        for sx in (1,-1): p.blob(5,4,(0.04,0.11,0.07),(sx*0.085,0.0,0.2),F,"Wing.L" if sx>0 else "Wing.R")
        for sx in (1,-1): p.box((0.012,0.018,0.018),(sx*0.058,0.11,0.285),"charcoal","Head")  # eyes
    else:
        p.blob(9,7,(0.2,0.3,0.2),(0,0,0.22),F,"Body",taper=-0.4,jitter=0.006)      # body, fuller at the breast
        p.blob(6,4,(0.09,0.1,0.13),(0,0.11,0.29),F,"Neck",rot=(-0.5,0,0))          # neck
        p.blob(7,5,(0.08,0.1,0.08),(0,0.16,0.36),F,"Head",jitter=0.003)            # head
        p.cone(0.018,0.0,0.05,(0,0.225,0.355),"beak","Head",rot=(-math.pi/2,0,0),seg=4)
        if comb:
            for k in range(3): p.box((0.012,0.025,0.03+0.01*(k==1)),(0,0.13+k*0.022,0.405+0.006*(k==1)),"comb-red","Head")
            p.blob(5,4,(0.02,0.02,0.035),(0,0.205,0.32),"comb-red","Head")       # wattle
        for sx in (1,-1): p.box((0.008,0.014,0.014),(sx*0.04,0.18,0.37),"charcoal","Head")  # eyes
        p.cone(0.07,0.01,0.12,(0,-0.15,0.29),F,"Tail",rot=(-2.2,0,0),seg=5)        # tail
        for sx in (1,-1): p.blob(6,4,(0.05,0.2,0.12),(sx*0.1,-0.01,0.24),F,"Wing.L" if sx>0 else "Wing.R",rot=(0.15,0,0))
    DZ=-0.025 if chick else -0.045
    if DZ:  # lower the body onto short legs, as a broiler stands
        for v in p.bm.verts: v.co.z+=DZ
    leg_h=0.11 if not chick else 0.075
    for sx,bn in ((1,"Leg.L"),(-1,"Leg.R")):
        lx=sx*0.05*(0.7 if chick else 1)
        p.cone(0.02 if not chick else 0.012,0.013 if not chick else 0.009,leg_h,(lx,0.005,leg_h/2),"beak",bn,seg=5)
        for a in (-0.5,0,0.5): p.box((0.008,0.05,0.008),(lx+math.sin(a)*0.02,0.02+math.cos(a)*0.02,0.004),"beak",bn,rot=(0,0,-a))
    # mesh
    me=bpy.data.meshes.new(name); 
    bmesh.ops.remove_doubles(p.bm, verts=p.bm.verts, dist=1e-5)
    bones_of=[v[p.dl] for v in p.bm.verts]; p.bm.to_mesh(me); p.bm.free()
    for poly in me.polygons: poly.use_smooth=False
    me.materials.append(mat)
    ob=bpy.data.objects.new(name,me); sc.collection.objects.link(ob)
    # armature
    ad=bpy.data.armatures.new(name+"Rig"); arm=bpy.data.objects.new(name+"Rig",ad); sc.collection.objects.link(arm)
    bpy.context.view_layer.objects.active=arm; bpy.ops.object.mode_set(mode="EDIT")
    for bn,(h,t,par) in BONES.items():
        dz=0 if bn=="Root" else (-0.025 if chick else -0.045)
        if bn.startswith("Leg"): h=(h[0],h[1],h[2]+dz)
        elif bn!="Root": h=(h[0],h[1],h[2]+dz); t=(t[0],t[1],t[2]+dz)
        b=ad.edit_bones.new(bn); b.head=h; b.tail=t if t!=h else (h[0],h[1],h[2]+0.05)
        if chick and bn in ("Neck","Tail"): pass
        if par: b.parent=ad.edit_bones[par]
    if chick:  # the chick's head sits lower and further back
        ad.edit_bones["Head"].head=(0,0.04,0.215); ad.edit_bones["Head"].tail=(0,0.1,0.255)
        for side in ("L","R"):
            w=ad.edit_bones["Wing."+side]; s_=1 if side=="L" else -1; w.head=(s_*0.085,0.05,0.185); w.tail=(s_*0.085,-0.05,0.175)
    bpy.ops.object.mode_set(mode="OBJECT")
    ob.parent=arm
    mod=ob.modifiers.new("Armature","ARMATURE"); mod.object=arm
    for bn in BONES: ob.vertex_groups.new(name=bn)
    names=list(p.bones)
    for vi,bi in enumerate(bones_of): ob.vertex_groups[names[bi]].add([vi],1.0,"REPLACE")
    arm.scale=(scale,scale,scale); arm.location.x=x
    return arm, ob

def key(pb, frame, rot=None, loc=None, scl=None):
    pb.rotation_mode="XYZ"
    if rot is not None: pb.rotation_euler=rot; pb.keyframe_insert("rotation_euler",frame=frame)
    if loc is not None: pb.location=loc; pb.keyframe_insert("location",frame=frame)
    if scl is not None: pb.scale=scl; pb.keyframe_insert("scale",frame=frame)

def clip(arm, name, frames, build, loop=True):
    arm.animation_data_create()
    act=bpy.data.actions.new(f"{name}")
    arm.animation_data.action=act
    for pb in arm.pose.bones: pb.rotation_mode="XYZ"; pb.rotation_euler=(0,0,0); pb.location=(0,0,0); pb.scale=(1,1,1)
    build(arm.pose.bones, frames)
    for fc in act.fcurves if hasattr(act,"fcurves") else []:
        for kp in fc.keyframe_points: kp.interpolation="BEZIER"
    tr=arm.animation_data.nla_tracks.new(); tr.name=name
    st=tr.strips.new(name,1,act); arm.animation_data.action=None
    return act

def idle(b,n):
    for f,(nk,hd,tl,br) in zip((1,13,25,37,49),((0,0,0,1),(0.08,0.35,0.08,1.02),(0,-0.25,0,1),(0.05,0.1,0.06,1.02),(0,0,0,1))):
        key(b["Neck"],f,rot=(nk,0,0)); key(b["Head"],f,rot=(0,0,hd)); key(b["Tail"],f,rot=(tl,0,0)); key(b["Body"],f,scl=(1,br,1))
def peck(b,n):
    for f,(nk,hd,bd) in zip((1,7,10,13,19,25),((0,0,0),(0.9,0.5,0.25),(1.0,0.6,0.3),(0.85,0.45,0.25),(0.2,0.05,0.05),(0,0,0))):
        key(b["Neck"],f,rot=(-nk,0,0)); key(b["Head"],f,rot=(-hd,0,0)); key(b["Body"],f,rot=(-bd,0,0))  # forward and down
def walk(b,n):
    for f,(l,r,bob,hd) in zip((1,7,13,19,25),((0.45,-0.45,0,0.02),(0,0,0.015,-0.02),(-0.45,0.45,0,0.02),(0,0,0.015,-0.02),(0.45,-0.45,0,0.02))):
        key(b["Leg.L"],f,rot=(l,0,0)); key(b["Leg.R"],f,rot=(r,0,0))
        key(b["Body"],f,loc=(0,bob,0),rot=(0,0,(l)*0.08)); key(b["Head"],f,loc=(0,hd,0))
        key(b["Wing.L"],f,rot=(0,0,0.05+abs(l)*0.1)); key(b["Wing.R"],f,rot=(0,0,-0.05-abs(l)*0.1))

birds=[("Chick","beak",0.35*2.2,False,True,-0.9),("Grower","broiler",0.65,True,False,-0.45),("Broiler","broiler",1.0,True,False,0.05),("Layer","layer-brown",0.88,True,False,0.6)]
made=[]
for (n,col,s,comb,chick,x) in birds:
    arm,ob=bird(n,col,s,comb=comb,chick=chick,x=x)
    for cn,fr,fn in (("Idle",49,idle),("Peck",25,peck),("Walk",25,walk)):
        clip(arm, cn, fr, fn)
    made.append((arm,ob))
sc.frame_start=1; sc.frame_end=49; sc.render.fps=24
tris=sum(sum(len(p.vertices)-2 for p in ob.data.polygons) for _,ob in made)
print("birds", [ (ob.name, sum(len(p.vertices)-2 for p in ob.data.polygons)) for _,ob in made], "total", tris)
