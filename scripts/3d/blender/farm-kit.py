# The farm kit (public/3d/farm.glb), 9.9b detail pass: two long houses built from 3 m bays that snap
# together, their gable ends, a lived-in ground with paths, tyre tracks, puddles and instanced scatter,
# the office, store, generator shed, water tank, boundary wall and gate, savanna trees, and the small
# things a working farm has lying about. Every face is UV-mapped to one swatch of the palette atlas
# (src/lib/3d/palette.ts; PAL below must match its order); skylights and puddles have their own
# materials. Big forms are bevelled (1.5 cm, one segment, weighted normals); fine parts (wire, ribs,
# streaks) are flat quads. Builds into a scene called "Kit", replacing what is there. Then run bake.py
# (ambient occlusion) and export.py (docs/marketing-3d.md, "The farm kit"):
#
#   ATLAS_PATH = "/path/to/fowlex/design/site/palette.png"
#   exec(open("/path/to/fowlex/scripts/3d/blender/farm-kit.py").read())
import bpy, bmesh, math, random
from mathutils import Vector, Matrix, noise
random.seed(8)
PAL=["charcoal","charcoal-mid","comb-red","cream","brand-teal","teal-light","laterite-deep","laterite","laterite-light","dust","litter","shavings","feed","leaf-dark","leaf","dry-grass","bark","zinc","zinc-shade","zinc-rust","block","block-light","timber","mesh","tarpaulin","broiler","layer-brown","beak","egg","bag-green","sky-noon","lamp"]
def uv(name):
    i=PAL.index(name); c=i%8; r=i//8
    return ((c+.5)/8, 1-(r+.5)/4)

sc=bpy.data.scenes.get("Kit") or bpy.data.scenes.new("Kit")
bpy.context.window.scene=sc
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
for c in list(sc.collection.children): sc.collection.children.unlink(c)
for m in [m for m in bpy.data.meshes if m.users==0]: bpy.data.meshes.remove(m)

img=bpy.data.images.load(ATLAS_PATH, check_existing=True); img.reload()
def palette_material(name, roughness=0.9, alpha=1.0):
    mat=bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes=True; nt=mat.node_tree
    bsdf=next(n for n in nt.nodes if n.type=="BSDF_PRINCIPLED")
    tex=next((n for n in nt.nodes if n.type=="TEX_IMAGE"),None) or nt.nodes.new("ShaderNodeTexImage")
    tex.image=img; tex.interpolation="Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value=roughness
    bsdf.inputs["Alpha"].default_value=alpha
    try: mat.surface_render_method="BLENDED" if alpha<1 else "DITHERED"
    except Exception: pass
    return mat
MAT=palette_material("Palette")
SKYLIGHT=palette_material("Skylight", roughness=0.35, alpha=0.55)   # translucent roof sheets
WATER=palette_material("Water", roughness=0.08)                      # puddles, the footbath

def collection(name):
    c=bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in sc.collection.children: sc.collection.children.link(c)
    for o in list(c.objects): bpy.data.objects.remove(o, do_unlink=True)
    return c

class B:
    """A mesh built from primitives. box/cyl/ico go in the bevelled body; quad/strip/fine parts don't."""
    def __init__(s,name):
        s.name=name; s.bm=bmesh.new(); s.uvl=s.bm.loops.layers.uv.new("UVMap")
        s.fine=bmesh.new(); s.fuvl=s.fine.loops.layers.uv.new("UVMap"); s.mats={}
    def _paint(s,bm,uvl,faces,color,mat=0):
        u=uv(color)
        for f in faces:
            f.material_index=mat
            for l in f.loops: l[uvl].uv=u
    def _place(s,bm,vs,loc,rz=0,rx=0,ry=0):
        for ang,ax in ((rx,'X'),(ry,'Y'),(rz,'Z')):
            if ang: bmesh.ops.rotate(bm,cent=(0,0,0),matrix=Matrix.Rotation(ang,3,ax),verts=vs)
        bmesh.ops.translate(bm,vec=loc,verts=vs)
    def box(s,size,loc,color,rz=0,rx=0,ry=0,bottom=True,fine=False):
        bm,uvl=(s.fine,s.fuvl) if fine else (s.bm,s.uvl)
        vs=bmesh.ops.create_cube(bm,size=1)["verts"]; bmesh.ops.scale(bm,vec=size,verts=vs)
        if not bottom:
            bmesh.ops.delete(bm,geom=[f for f in {f for v in vs for f in v.link_faces} if f.normal.z<-0.9],context='FACES_ONLY')
            vs=[v for v in vs if v.is_valid]
        s._place(bm,vs,loc,rz,rx,ry); s._paint(bm,uvl,{f for v in vs for f in v.link_faces},color)
    def cyl(s,r1,r2,d,loc,color,seg=8,rz=0,rx=0,ry=0,caps=True,fine=False):
        bm,uvl=(s.fine,s.fuvl) if fine else (s.bm,s.uvl)
        vs=bmesh.ops.create_cone(bm,cap_ends=caps,segments=seg,radius1=r1,radius2=r2,depth=d)["verts"]
        s._place(bm,vs,loc,rz,rx,ry); s._paint(bm,uvl,{f for v in vs for f in v.link_faces},color)
    def ico(s,radius,loc,color,scale=(1,1,1),sub=1,jitter=.1,fine=False):
        bm,uvl=(s.fine,s.fuvl) if fine else (s.bm,s.uvl)
        vs=bmesh.ops.create_icosphere(bm,subdivisions=sub,radius=radius)["verts"]
        bmesh.ops.scale(bm,vec=scale,verts=vs)
        for v in vs: v.co+=Vector((random.uniform(-1,1),random.uniform(-1,1),random.uniform(-.5,.5)))*radius*jitter
        s._place(bm,vs,loc); s._paint(bm,uvl,{f for v in vs for f in v.link_faces},color)
    def poly(s,pts,color,mat=0,fine=True):
        bm,uvl=(s.fine,s.fuvl) if fine else (s.bm,s.uvl)
        vs=[bm.verts.new(p) for p in pts]; f=bm.faces.new(vs); s._paint(bm,uvl,[f],color,mat); return f
    def strip(s,a,b,width,color,up=(0,0,1),mat=0,both=True):
        """A flat ribbon from a to b, `width` wide across `up` × (b − a): wire, ribs, streaks, tracks."""
        a=Vector(a); b=Vector(b); d=(b-a).normalized(); side=d.cross(Vector(up)).normalized()*width/2
        p=[a-side,b-side,b+side,a+side]
        s.poly(p,color,mat)
        if both: s.poly(p[::-1],color,mat)
    def done(s,col,loc=(0,0,0),bevel=0.015):
        """The object: the body bevelled (modifiers applied, weighted normals kept), the fine parts joined in."""
        for bm in (s.bm,s.fine): bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=0.0001)
        def make(bm,name):
            me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
            for m in (MAT,SKYLIGHT,WATER): me.materials.append(m)
            o=bpy.data.objects.new(name,me); col.objects.link(o); o.location=loc; return o
        has_fine=len(s.fine.faces)>0
        o=make(s.bm,s.name)
        if bevel and len(o.data.polygons):
            mod=o.modifiers.new("Bevel","BEVEL"); mod.width=bevel; mod.segments=1; mod.limit_method="ANGLE"
            mod.angle_limit=math.radians(35); mod.harden_normals=True; mod.use_clamp_overlap=True
            wn=o.modifiers.new("Weighted","WEIGHTED_NORMAL"); wn.keep_sharp=True
            with bpy.context.temp_override(object=o, active_object=o):
                for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
        if has_fine:
            f=make(s.fine,s.name+"_fine")
            for p in f.data.polygons: p.use_smooth=False
            with bpy.context.temp_override(active_object=o, object=o, selected_objects=[o,f], selected_editable_objects=[o,f]):
                bpy.ops.object.join()
        else:
            s.fine.free()
        return o

def scatter(col, name, build, spots, color_of=None):
    """Instanced scatter: one mesh, linked to an object per spot (exported as GPU instances)."""
    proto=B(name); build(proto); src=proto.done(col, bevel=0)
    src.location=spots[0][0]; src.rotation_euler=(0,0,spots[0][1]); src.scale=[spots[0][2]]*3
    for i,(loc,rz,sz) in enumerate(spots[1:]):
        o=bpy.data.objects.new(f"{name}.{i:03d}", src.data); col.objects.link(o)
        o.location=loc; o.rotation_euler=(0,0,rz); o.scale=(sz,sz,sz)
    return src

# ---------------------------------------------------------------- the ground
def ground_z(x, y):
    """Gentle rolling ground: nearly flat inside the compound, more roll beyond the wall."""
    inside = abs(x) < 36 and -26 < y < 40
    roll = noise.noise(Vector((x/28, y/28, 0.5)))*0.9 + noise.noise(Vector((x/9, y/9, 2)))*0.12
    return roll*(0.08 if inside else 1.0)

def tracks_path(t):
    """The pickup's tyre tracks: in at the gate, along the road side of the houses, to the store."""
    pts=[(-26,-26),(-24,-18),(-20,-10),(-19,2),(-18,12),(-15,19.2)]
    i=min(int(t*(len(pts)-1)),len(pts)-2); u=t*(len(pts)-1)-i
    (x0,y0),(x1,y1)=pts[i],pts[i+1]; return (x0+(x1-x0)*u, y0+(y1-y0)*u)

def ground(col):
    g=B("Ground"); N=60; S=160/N; half=80
    vs={}
    for i in range(N+1):
        for j in range(N+1):
            x=-half+i*S; y=-half+j*S; vs[i,j]=g.bm.verts.new((x,y,ground_z(x,y)))
    for i in range(N):
        for j in range(N):
            x=-half+(i+.5)*S; y=-half+(j+.5)*S
            inside=abs(x)<34 and -24<y<38
            n=noise.noise(Vector((x/16,y/16,1))); n2=noise.noise(Vector((x/6,y/6,3)))
            if inside:
                col_=("laterite-light" if n>0.3 else "dust" if n2>0.45 else "laterite-deep" if n<-0.42 else "laterite")
                if abs(x)<19 and -6<y<20: col_="laterite-light" if n2>0 else "laterite"   # the swept yard between houses
            else:
                col_=("dry-grass" if n>-0.05 else "leaf" if n<-0.5 else "laterite" if n2>0.35 else "dry-grass")
            f=g.bm.faces.new((vs[i,j],vs[i+1,j],vs[i+1,j+1],vs[i,j+1])); g._paint(g.bm,g.uvl,[f],col_)
    # the road past the gate and worn footpaths, as ribbons laid on the ground
    for k in range(40):
        y0=-80+k*4; g.strip((-26,y0,ground_z(-26,y0)+0.02),(-26,y0+4,ground_z(-26,y0+4)+0.02),4.4,"dust",both=False)
    for (a,b_) in [((-26,-24),(-15,-14)),((-12,-12),(-1,-6)),((-12,-12),(-14,19)),((18,-6),(18,20))]:
        n=12
        for k in range(n):
            t0=k/n; t1=(k+1)/n
            x0=a[0]+(b_[0]-a[0])*t0; y0=a[1]+(b_[1]-a[1])*t0; x1=a[0]+(b_[0]-a[0])*t1; y1=a[1]+(b_[1]-a[1])*t1
            g.strip((x0,y0,ground_z(x0,y0)+0.015),(x1,y1,ground_z(x1,y1)+0.015),1.1,"laterite-light",both=False)
    # tyre tracks: two dark ruts 1.6 m apart
    for k in range(60):
        t0=k/60; t1=(k+1)/60; (x0,y0)=tracks_path(t0); (x1,y1)=tracks_path(t1)
        d=Vector((x1-x0,y1-y0,0)).normalized(); side=Vector((-d.y,d.x,0))*0.8
        for sgn in (-1,1):
            a=Vector((x0,y0,0))+side*sgn; b_=Vector((x1,y1,0))+side*sgn
            a.z=ground_z(a.x,a.y)+0.025; b_.z=ground_z(b_.x,b_.y)+0.025
            g.strip(a,b_,0.32,"laterite-deep",both=False)
    o=g.done(col,bevel=0)
    # puddles where the drinkers drain, off the east gables: irregular, glassy
    p=B("Puddles")
    for (cx,cy) in [(19.5,1.5),(20.5,-1.2),(19.8,15.6),(21.0,13.2),(-16.5,-13.5)]:
        r=random.uniform(0.6,1.3); pts=[]
        for k in range(9):
            a=k/9*math.tau; rr=r*(0.7+0.3*noise.noise(Vector((cx+math.cos(a),cy+math.sin(a),4)))+0.25)
            pts.append((cx+rr*math.cos(a), cy+rr*math.sin(a)*0.7, ground_z(cx,cy)+0.03))
        p.poly(pts,"teal-light",mat=2)
        p.poly([(x,y,z-0.005) for x,y,z in pts][::-1],"laterite-deep")
    p.done(col,bevel=0)
    return o

def scatter_ground(col):
    """Stones, grass tufts and fallen leaves, instanced, more of them beyond the wall."""
    rs=random.Random(31)
    def spots(n, near, avoid_houses=True):
        out=[]
        while len(out)<n:
            x=rs.uniform(-78,78); y=rs.uniform(-78,78)
            inside=abs(x)<34 and -24<y<38
            if near and not inside: continue
            if not near and inside and rs.random()<0.85: continue
            if avoid_houses and abs(x)<19.5 and (-5.5<y<5.5 or 8.5<y<19.5): continue
            out.append(((x,y,ground_z(x,y)), rs.uniform(0,math.tau), rs.uniform(0.6,1.4)))
        return out
    def stone(b): b.ico(0.11,(0,0,0.03),"block",scale=(1.3,1,0.6),sub=0,jitter=0.25)
    def stone_dark(b): b.ico(0.14,(0,0,0.04),"laterite-deep",scale=(1.2,1,0.55),sub=0,jitter=0.25)
    def tuft(b):
        for k in range(3):
            a=k*math.pi/3; d=Vector((math.cos(a),math.sin(a),0))*0.18
            b.poly([(-d.x,-d.y,0),(d.x,d.y,0),(d.x*0.4,d.y*0.4,0.32),(-d.x*0.4,-d.y*0.4,0.28)],"dry-grass")
            b.poly([(-d.x*0.4,-d.y*0.4,0.28),(d.x*0.4,d.y*0.4,0.32),(d.x,d.y,0),(-d.x,-d.y,0)],"dry-grass")
    def leaf(b): b.poly([(0,0,0.01),(0.07,0.02,0.01),(0.09,0.06,0.012),(0.02,0.05,0.01)],"bark")
    scatter(col,"Scatter_Stones",stone,spots(110,True)+spots(60,False))
    scatter(col,"Scatter_StonesDark",stone_dark,spots(70,True))
    scatter(col,"Scatter_Tufts",tuft,spots(80,True)+spots(420,False))
    scatter(col,"Scatter_Leaves",leaf,[((-22+rs.uniform(-4,4),-20+rs.uniform(-4,4),0.0),rs.uniform(0,6.3),1) for _ in range(120)])

# ---------------------------------------------------------------- the houses
BAY=3.0; W=9.0; WALL=0.9; EAVE=2.6; RIDGE=4.1; OVER=0.9; SLOPE=(RIDGE-EAVE)/(W/2); ANG=math.atan(SLOPE)

def bay(name, col, loc, curtain=0.0, skylight=False, rs=None):
    """One 3 m bay, centred on its origin, x along the house. curtain: how far the side tarp is down (0–1)."""
    b=B(name); L=BAY; rs=rs or random
    # the floor: deep litter in patches, darker under the feeders
    for i in range(3):
        for j in range(6):
            x0=-L/2+i*L/3; y0=-W/2+j*W/6
            c=rs.choice(["litter","litter","shavings","litter"]) if j not in (1,4) else rs.choice(["litter","feed"])
            b.poly([(x0,y0,0.06),(x0+L/3,y0,0.06),(x0+L/3,y0+W/6,0.06),(x0,y0+W/6,0.06)],c)
    for sg in (-1,1):
        y=sg*W/2
        b.box((L,0.22,WALL),(0,y,WALL/2),"block",bottom=False)
        b.box((L,0.28,0.06),(0,y,WALL+0.03),"block-light")                            # the coping
        for z in (0.225,0.45,0.675):                                                   # block courses
            b.strip((-L/2,y+sg*0.112,z),(L/2,y+sg*0.112,z),0.012,"charcoal-mid",up=(0,sg,0))
        b.box((0.12,0.12,EAVE-WALL),(-L/2+0.06,y,WALL+(EAVE-WALL)/2),"timber",bottom=False)
        b.box((L,0.1,0.1),(0,y,EAVE-0.05),"timber")                                   # the wall plate
        for k in range(6):                                                             # wire mesh: flat strands
            x=-L/2+0.25+k*0.5
            b.strip((x,y+sg*0.05,WALL+0.06),(x,y+sg*0.05,EAVE-0.1),0.02,"mesh",up=(0,sg,0))
        for z in (WALL+0.4,WALL+0.85,WALL+1.3):
            b.strip((-L/2,y+sg*0.05,z),(L/2,y+sg*0.05,z),0.02,"mesh",up=(0,sg,0))
        # the tarpaulin: rolled under the eaves, or let down part-way
        drop=(EAVE-WALL-0.25)*curtain
        b.cyl(0.13,0.13,L,(0,y+sg*0.17,EAVE-0.22-drop),"tarpaulin",seg=6,ry=math.pi/2,caps=False,fine=True)
        if drop>0.05: b.box((L,0.03,drop),(0,y+sg*0.17,EAVE-0.22-drop/2),"tarpaulin",fine=True)
        # the roof: slab, underside, corrugation ribs and rust streaks as flat strips
        lo=EAVE-OVER*SLOPE; out=W/2+OVER
        top=[(-L/2,sg*out,lo),(L/2,sg*out,lo),(L/2,0,RIDGE),(-L/2,0,RIDGE)]
        if sg>0: top=top[::-1]
        b.poly(top,"zinc" if sg<0 else "zinc-shade")
        b.poly([(x,y_,z-0.04) for x,y_,z in top][::-1],"zinc-shade")
        for k in range(8):
            x=-L/2+0.19+k*0.375
            b.strip((x,sg*(out-0.02),lo+0.012),(x,sg*0.15,RIDGE-0.15*SLOPE+0.012),0.05,"zinc-shade" if sg<0 else "charcoal-mid",up=(0,-sg*SLOPE,1),both=False)
        for k in range(rs.randint(1,3)):                                               # rust runs down the slope
            x=rs.uniform(-1.3,1.3); y0=rs.uniform(0.6,2.2); y1=y0+rs.uniform(1.2,3.6)
            y1=min(y1,out-0.05)
            b.strip((x,sg*y0,RIDGE-y0*SLOPE+0.018),(x,sg*y1,RIDGE-y1*SLOPE+0.018),rs.uniform(0.06,0.16),"zinc-rust",up=(0,-sg*SLOPE,1),both=False)
        b.strip((-L/2,sg*(out-0.25),lo+0.25*SLOPE+0.02),(L/2,sg*(out-0.25),lo+0.25*SLOPE+0.02),0.35,"dust",up=(0,-sg*SLOPE,1),both=False)  # dust at the eaves
        if skylight and sg<0:                                                          # a translucent sheet, framed
            y0,y1=1.2,3.0
            pts=[(-0.45,-y0,RIDGE-y0*SLOPE+0.022),(0.45,-y0,RIDGE-y0*SLOPE+0.022),(0.45,-y1,RIDGE-y1*SLOPE+0.022),(-0.45,-y1,RIDGE-y1*SLOPE+0.022)]
            b.poly(pts[::-1],"cream",mat=1)
    for sg in (-1,1):                                                                  # rafters and the ridge cap
        b.box((0.08,W/2/math.cos(ANG),0.12),(-L/2+0.06,sg*W/4,(EAVE+RIDGE)/2-0.08),"timber",rx=-sg*ANG)
    b.box((L,0.32,0.08),(0,0,RIDGE+0.03),"zinc-shade")
    # inside: two feeder lines (pans 35 cm across, hung from a wire), two nipple drinker lines, a bulb
    for j in (-1.6,1.6):
        b.strip((-L/2,j,2.3),(L/2,j,2.3),0.01,"mesh",up=(0,1,0),fine=True) if False else None
        b.strip((-L/2,j,2.3),(L/2,j,2.3),0.012,"mesh",up=(0,0,1))
        x=0.0
        b.cyl(0.175,0.16,0.05,(x,j,0.09),"comb-red",seg=10)                            # pan
        b.cyl(0.06,0.06,0.34,(x,j,0.29),"comb-red",seg=8)                              # tube
        b.cyl(0.1,0.06,0.04,(x,j,0.47),"comb-red",seg=8)                               # lid
        b.strip((x,j,0.49),(x,j,2.3),0.008,"mesh",up=(1,0,0))
    for j in (-3.0,0.0,3.0):
        z=0.36
        b.cyl(0.018,0.018,L,(0,j,z),"block-light",seg=5,ry=math.pi/2,caps=False,fine=True)   # the water line
        b.strip((0,j,z),(0,j,2.3),0.008,"mesh",up=(1,0,0))
        for k in range(10):
            b.cyl(0.02,0.006,0.05,(-L/2+0.15+k*0.3,j,z-0.04),"comb-red",seg=4,fine=True)      # nipples with drip cups
    b.strip((0,0,RIDGE-0.1),(0,0,2.45),0.008,"charcoal",up=(1,0,0))                    # a bulb on its wire
    b.ico(0.05,(0,0,2.4),"lamp",sub=1,jitter=0,fine=True)
    return b.done(col,loc)

def gable(name, col, loc, sg, door=False):
    g=B(name); t=0.22
    g.box((t,W,EAVE),(0,0,EAVE/2),"block-light",bottom=False)
    for side in (1,-1):
        x=side*t/2; p=[(x,-W/2,EAVE),(x,W/2,EAVE),(x,0,RIDGE)]
        if side<0: p=p[::-1]
        g.poly(p,"block-light")
    g.poly([(t/2,W/2,EAVE),(-t/2,W/2,EAVE),(-t/2,0,RIDGE),(t/2,0,RIDGE)],"block-light")
    g.poly([(-t/2,-W/2,EAVE),(t/2,-W/2,EAVE),(t/2,0,RIDGE),(-t/2,0,RIDGE)],"block-light")
    for z in (0.225,0.45,0.675):
        g.strip((sg*0.112,-W/2,z),(sg*0.112,W/2,z),0.012,"charcoal-mid",up=(sg,0,0))
    g.box((0.05,W+0.06,0.4),(sg*0.12,0,0.2),"block")                                 # a darker plinth
    for k in (-1,1): g.box((0.06,0.7,0.5),(sg*0.12,k*1.6,EAVE+0.3),"mesh")            # vents
    if door:
        g.box((0.08,1.3,2.1),(sg*0.13,0,1.05),"timber"); g.box((0.09,0.06,2.1),(sg*0.14,0,1.05),"bark")
        g.box((0.1,1.5,0.1),(sg*0.15,0,2.15),"timber")
    lo=EAVE-OVER*SLOPE; out=W/2+OVER
    for s2 in (-1,1):
        top=[(-0.3,s2*out,lo),(0.3,s2*out,lo),(0.3,0,RIDGE),(-0.3,0,RIDGE)]
        if s2>0: top=top[::-1]
        g.poly([(x+sg*0.2,y,z) for x,y,z in top],"zinc" if s2<0 else "zinc-shade")
    return g.done(col,loc)

def house(prefix, ox, oy, bays=12, curtains=None, seed=1):
    col=collection(prefix); rs=random.Random(seed); L=bays*BAY
    curtains=curtains or {}
    for i in range(bays):
        bay(f"{prefix}_Bay{i:02d}", col, (ox-L/2+BAY/2+i*BAY, oy, 0), curtain=curtains.get(i,0.0), skylight=(i%3==1), rs=rs)
    gable(f"{prefix}_GableWest", col, (ox-L/2-0.11, oy, 0), -1, door=True)
    gable(f"{prefix}_GableEast", col, (ox+L/2+0.11, oy, 0), 1)
    apron=B(f"{prefix}_Apron")                                                        # a concrete slab round the base
    apron.box((L+1.6,W+1.6,0.12),(ox,oy,0.04),"block-light"); apron.done(col)
    return col
