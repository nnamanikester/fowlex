# The 9.9 hero egg (public/3d/egg.glb), at real size (6 cm): a brown egg pre-cut into a bottom cup and
# three top shards that sit together, a crack that grows across it (the "Crack" morph target on the
# EggCrack mesh), and a day-old chick inside. One clip, "Hatch" (3 s): the egg wobbles and cracks, the
# shards fall away, and the chick rises with a soft squash and stretch. Builds into a scene "Egg".
import bpy, bmesh, math, random
from mathutils import Vector, Euler
random.seed(5)
PAL=["charcoal","charcoal-mid","comb-red","cream","brand-teal","teal-light","laterite-deep","laterite","laterite-light","dust","litter","shavings","feed","leaf-dark","leaf","dry-grass","bark","zinc","zinc-shade","zinc-rust","block","block-light","timber","mesh","tarpaulin","broiler","layer-brown","beak","egg","bag-green","sky-noon","lamp"]
def uv(name):
    i=PAL.index(name); c=i%8; r=i//8
    return ((c+.5)/8, 1-(r+.5)/4)
sc=bpy.data.scenes.get("Egg") or bpy.data.scenes.new("Egg")
bpy.context.window.scene=sc
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
for a in [a for a in bpy.data.actions if a.name.startswith("Hatch")]: bpy.data.actions.remove(a)
mat=bpy.data.materials["Palette"]
H=0.06; R=0.022; CUT=0.62*H  # egg height, radius, where the top comes off

def egg_profile(t):
    """Radius at height fraction t (0 bottom, 1 top): fuller below, pointed above."""
    return R*math.sin(math.pi*t)**(0.5 if t<0.5 else 0.72)*(1.04 if t<0.5 else 1.0)
def shell(name, keep):
    """The egg's surface, only the faces keep() accepts, coloured egg outside and shavings inside."""
    bm=bmesh.new(); uvl=bm.loops.layers.uv.new("UVMap")
    SEG=14; RINGS=12; rows=[]
    for i in range(RINGS+1):
        t=i/RINGS; z=t*H; r=egg_profile(t)
        if i in (0,RINGS): rows.append([bm.verts.new((0,0,z))]); continue
        rows.append([bm.verts.new((r*math.cos(2*math.pi*k/SEG), r*math.sin(2*math.pi*k/SEG), z)) for k in range(SEG)])
    faces=[]
    for i in range(RINGS):
        for k in range(SEG):
            a=rows[i]; b=rows[i+1]
            # counter-clockwise seen from outside, so the shell faces out (it bakes and draws the right way)
            if len(a)==1: vs=[a[0], b[k], b[(k+1)%SEG]]
            elif len(b)==1: vs=[a[k], a[(k+1)%SEG], b[0]]
            else: vs=[a[k], a[(k+1)%SEG], b[(k+1)%SEG], b[k]]
            c=sum((v.co for v in vs),Vector())/len(vs)
            ang=(math.atan2(c.y,c.x)+2*math.pi)%(2*math.pi)
            # a zigzag cut line: the top comes away along teeth, not a straight ring
            zig=CUT+0.004*(1 if (k%2) else -1)
            if keep(c.z>zig, ang): faces.append(bm.faces.new(vs))
    for f in faces:
        for l in f.loops: l[uvl].uv=uv("egg")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    # inside of the shell: a second, slightly smaller, inward-facing skin in shavings-white
    inner=bmesh.ops.duplicate(bm, geom=list(bm.faces))["geom"]
    ifaces=[g for g in inner if isinstance(g,bmesh.types.BMFace)]; ivs={v for f in ifaces for v in f.verts}
    for v in ivs: v.co=Vector((v.co.x*0.92, v.co.y*0.92, v.co.z*0.97+H*0.015))
    bmesh.ops.reverse_faces(bm, faces=ifaces)
    for f in ifaces:
        for l in f.loops: l[uvl].uv=uv("shavings")
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth=False
    me.materials.append(mat); o=bpy.data.objects.new(name,me); sc.collection.objects.link(o); return o

root=bpy.data.objects.new("Egg",None); sc.collection.objects.link(root)
cup=shell("EggCup", lambda top,a: not top); cup.parent=root
shards=[]
for i in range(3):
    lo=i*2*math.pi/3; hi=(i+1)*2*math.pi/3
    s=shell(f"EggShard{i}", lambda top,a,lo=lo,hi=hi: top and lo<=a<hi); s.parent=root; shards.append(s)

# The crack: a dark zigzag strip around the cut line; its morph grows it from one point to the whole.
bm=bmesh.new(); uvl=bm.loops.layers.uv.new("UVMap")
N=28; pts=[]
for k in range(N+1):
    a=2*math.pi*k/N*0.85+0.3; z=CUT+0.004*(1 if k%2 else -1); r=egg_profile(z/H)*1.01
    pts.append(Vector((r*math.cos(a), r*math.sin(a), z)))
top=[bm.verts.new(p+Vector((0,0,0.0012))) for p in pts]; bot=[bm.verts.new(p-Vector((0,0,0.0012))) for p in pts]
for k in range(N):
    f=bm.faces.new((bot[k],bot[k+1],top[k+1],top[k]))
    for l in f.loops: l[uvl].uv=uv("charcoal")
me=bpy.data.meshes.new("EggCrack"); bm.to_mesh(me); bm.free(); me.materials.append(mat)
crack=bpy.data.objects.new("EggCrack",me); sc.collection.objects.link(crack); crack.parent=root
crack.shape_key_add(name="Basis")
grown=crack.shape_key_add(name="Crack")
start=pts[0]
for i,v in enumerate(me.vertices): crack.data.shape_keys.key_blocks["Basis"].data[i].co=start  # basis: collapsed to the first point
for i,p in enumerate(pts): grown.data[i].co=p+Vector((0,0,0.0012)); grown.data[N+1+i].co=p-Vector((0,0,0.0012))

# The chick, curled small inside, a copy of the birds' chick without its rig.
src=bpy.data.objects.get("Chick")
chick=bpy.data.objects.new("EggChick", src.data.copy()); sc.collection.objects.link(chick); chick.parent=root
for g in list(chick.vertex_groups): chick.vertex_groups.remove(g)
chick.scale=(0.2,0.2,0.2); chick.location=(0,0,0.004)

def nla(obj, act):
    tr=obj.animation_data.nla_tracks.new(); tr.name="Hatch"; tr.strips.new("Hatch",1,act); obj.animation_data.action=None
def obj_keys(obj, frames):
    obj.animation_data_create(); act=bpy.data.actions.new("Hatch"+obj.name); obj.animation_data.action=act
    for f,(loc,rot,scl) in frames:
        obj.location=loc; obj.rotation_euler=rot; obj.scale=scl
        obj.keyframe_insert("location",frame=f); obj.keyframe_insert("rotation_euler",frame=f); obj.keyframe_insert("scale",frame=f)
    nla(obj, act)
# the egg wobbles, then settles
obj_keys(root,[(f,((0,0,0),(w*0.06,w*0.04,0),(1,1,1))) for f,w in ((1,0),(6,1),(10,-1),(14,0.8),(18,-0.6),(22,0.4),(26,-0.2),(30,0),(72,0))])
# the crack grows
kd=crack.data.shape_keys; kd.animation_data_create(); act=bpy.data.actions.new("HatchCrack"); kd.animation_data.action=act
for f,v in ((1,0),(8,0.15),(16,0.55),(28,1.0),(72,1.0)):
    kd.key_blocks["Crack"].value=v; kd.key_blocks["Crack"].keyframe_insert("value",frame=f)
tr=kd.animation_data.nla_tracks.new(); tr.name="Hatch"; tr.strips.new("Hatch",1,act); kd.animation_data.action=None
# the crack disappears with the shards (it rides on the top): shrink it away once they fall
obj_keys(crack,[(1,((0,0,0),(0,0,0),(1,1,1))),(31,((0,0,0),(0,0,0),(1,1,1))),(33,((0,0,0),(0,0,0),(0.001,0.001,0.001))),(72,((0,0,0),(0,0,0),(0.001,0.001,0.001)))])
# the shards lift, tip outward and land beside the cup; each turns about its own centre
for i,s in enumerate(shards):
    me=s.data; c=sum((v.co for v in me.vertices),Vector())/len(me.vertices)
    for v in me.vertices: v.co-=c
    a=(i+0.5)*2*math.pi/3; out=Vector((math.cos(a),math.sin(a),0))
    land=c+out*0.04+Vector((0,0,0.004-c.z))
    obj_keys(s,[(1,(tuple(c),(0,0,0),(1,1,1))),(30,(tuple(c),(0,0,0),(1,1,1))),
                (36,(tuple(c+out*0.01+Vector((0,0,0.012))),(out.y*0.7,-out.x*0.7,0.2),(1,1,1))),
                (46,(tuple(land),(out.y*2.6,-out.x*2.6,0.5),(1,1,1))),
                (72,(tuple(land),(out.y*2.6,-out.x*2.6,0.5),(1,1,1)))])
# the chick: curled small inside (hidden by the shell), unfolding as it rises, a soft squash and stretch,
# then standing in the cup at a day-old chick's size (about 6 cm)
c0=0.2; ci=0.1
obj_keys(chick,[(1,((0,0,0.006),(0,0,0),(ci,ci,ci*0.9))),(30,((0,0,0.006),(0,0,0),(ci,ci,ci*0.9))),
                (38,((0,0,0.010),(0,0,0),(c0*0.75,c0*0.75,c0*0.7))),(46,((0,0,0.014),(0,0,0),(c0*0.92,c0*0.92,c0*1.12))),
                (54,((0,0,0.016),(0,0,0.25),(c0*1.04,c0*1.04,c0*0.95))),(62,((0,0,0.016),(0,0,0.1),(c0,c0,c0))),(72,((0,0,0.016),(0,0,0),(c0,c0,c0)))])
sc.frame_start=1; sc.frame_end=72; sc.render.fps=24
print("egg", [(o.name, sum(len(p.vertices)-2 for p in o.data.polygons)) for o in sc.objects if o.type=="MESH"])
