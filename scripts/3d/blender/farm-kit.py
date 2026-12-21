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
    def strip(s,a,b,width,color,up=(0,0,1),mat=0,both=False):
        """A flat ribbon from a to b, `width` wide across `up` × (b − a): wire, ribs, streaks, tracks.
        One-sided is enough: the palette material is double-sided in glTF."""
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
    g=B("Ground"); N=60; S=160/N; half=80; rj=random.Random(5)
    vs={}
    for i in range(N+1):
        for j in range(N+1):
            x=-half+i*S; y=-half+j*S
            if 0<i<N and 0<j<N:  # jitter the grid so its cells read as earth, not tiles
                x+=rj.uniform(-0.38,0.38)*S; y+=rj.uniform(-0.38,0.38)*S
            vs[i,j]=g.bm.verts.new((x,y,ground_z(x,y)))
    for i in range(N):
        for j in range(N):
            x=-half+(i+.5)*S; y=-half+(j+.5)*S
            inside=abs(x)<34 and -24<y<38
            n=noise.noise(Vector((x/22,y/22,1)))
            if inside:
                col_="laterite-light" if n>0.28 else "laterite"
            else:
                col_="leaf" if n<-0.5 else "laterite" if n>0.62 else "dry-grass"
            f=g.bm.faces.new((vs[i,j],vs[i+1,j],vs[i+1,j+1],vs[i,j+1])); g._paint(g.bm,g.uvl,[f],col_)
    o=g.done(col,bevel=0)
    # the road past the gate, worn footpaths and tyre tracks: ribbons laid on the ground, their own
    # object so they don't overlap the ground in its lightmap
    g=B("Paths")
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
    g.done(col,bevel=0)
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
    def leaf(b): b.poly([(0,0,0.01),(0.07,0.02,0.01),(0.09,0.06,0.012),(0.02,0.05,0.01)],"bark")
    scatter(col,"Scatter_Stones",stone,spots(90,True)+spots(40,False))
    scatter(col,"Scatter_StonesDark",stone_dark,spots(50,True))
    scatter(col,"Scatter_Tufts",tuft,spots(70,True)+spots(330,False))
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
        b.box((0.12,0.12,EAVE-WALL),(-L/2+0.06,y,WALL+(EAVE-WALL)/2),"timber",bottom=False,fine=True)
        b.box((L,0.1,0.1),(0,y,EAVE-0.05),"timber",fine=True)                         # the wall plate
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
        b.box((0.08,W/2/math.cos(ANG),0.12),(-L/2+0.06,sg*W/4,(EAVE+RIDGE)/2-0.08),"timber",rx=-sg*ANG,fine=True)
    b.box((L,0.32,0.08),(0,0,RIDGE+0.03),"zinc-shade")
    # inside: two feeder lines (pans 35 cm across, hung from a wire), two nipple drinker lines, a bulb
    for j in (-1.6,1.6):
        b.strip((-L/2,j,2.3),(L/2,j,2.3),0.012,"mesh",up=(0,0,1))
        x=0.0
        b.cyl(0.175,0.16,0.05,(x,j,0.09),"comb-red",seg=10,fine=True)                  # pan
        b.cyl(0.06,0.06,0.34,(x,j,0.29),"comb-red",seg=8,caps=False,fine=True)         # tube
        b.cyl(0.1,0.06,0.04,(x,j,0.47),"comb-red",seg=8,fine=True)                     # lid
        b.strip((x,j,0.49),(x,j,2.3),0.008,"mesh",up=(1,0,0))
    for j in (-3.0,0.0,3.0):
        z=0.36
        b.cyl(0.018,0.018,L,(0,j,z),"block-light",seg=5,ry=math.pi/2,caps=False,fine=True)   # the water line
        b.strip((0,j,z),(0,j,2.3),0.008,"mesh",up=(1,0,0))
        for k in range(5):
            b.cyl(0.022,0.006,0.05,(-L/2+0.3+k*0.6,j,z-0.04),"comb-red",seg=3,caps=False,fine=True)  # nipples with drip cups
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

BAY_MESHES={}
def bay_variant(col, curtain, skylight):
    """One mesh per kind of bay (plain, skylight, curtain part-way, curtain down), shared by every bay
    of that kind: the file holds four bays, not twenty-four, and each bay is still its own node."""
    key=(round(curtain,2), skylight)
    if key not in BAY_MESHES:
        o=bay(f"BayMesh_{len(BAY_MESHES)}", col, (0,0,0), curtain=curtain, skylight=skylight, rs=random.Random(len(BAY_MESHES)+3))
        BAY_MESHES[key]=o.data; bpy.data.objects.remove(o, do_unlink=True)
    return BAY_MESHES[key]

def house(prefix, ox, oy, bays=12, curtains=None, seed=1):
    col=collection(prefix); L=bays*BAY
    curtains=curtains or {}
    for i in range(bays):
        me=bay_variant(col, curtains.get(i,0.0), i%3==1)
        o=bpy.data.objects.new(f"{prefix}_Bay{i:02d}", me); col.objects.link(o); o.location=(ox-L/2+BAY/2+i*BAY, oy, 0)
    gable(f"{prefix}_GableWest", col, (ox-L/2-0.11, oy, 0), -1, door=True)
    gable(f"{prefix}_GableEast", col, (ox+L/2+0.11, oy, 0), 1)
    apron=B(f"{prefix}_Apron")                                                        # a concrete slab round the base
    apron.box((L+1.6,W+1.6,0.12),(ox,oy,0.04),"block-light"); apron.done(col)
    return col

# ---------------------------------------------------------------- the compound
def gz(x,y): return ground_z(x,y)

def office(col, ox, oy):
    o=B("Office"); z0=gz(ox,oy)
    o.box((8,5,2.8),(ox,oy,z0+1.4),"block-light",bottom=False)
    o.box((8.2,5.2,0.35),(ox,oy,z0+0.17),"block")                                       # a darker plinth
    o.box((8.8,6.4,0.1),(ox,oy-0.2,z0+3.0),"zinc",rx=0.08)
    o.box((8.8,0.6,0.1),(ox,oy-3.1,z0+2.7),"zinc-shade")
    for x in (-3.6,0,3.6): o.box((0.15,0.15,2.6),(ox+x,oy-3.1,z0+1.3),"timber",bottom=False)
    o.box((8.4,1.6,0.12),(ox,oy-3.0,z0+0.06),"block-light")                            # veranda slab
    o.box((1.0,0.08,2.1),(ox-1.5,oy-2.53,z0+1.05),"brand-teal")
    for x in (1.5,2.9,-3.2):
        o.box((0.9,0.06,0.9),(ox+x,oy-2.53,z0+1.6),"charcoal-mid")
        for k in range(4): o.strip((ox+x-0.45,oy-2.57,z0+1.25+k*0.22),(ox+x+0.45,oy-2.57,z0+1.25+k*0.22),0.025,"mesh",up=(0,-1,0))
    o.strip((ox-4,oy-2.52,z0+0.5),(ox+4,oy-2.52,z0+0.5),0.6,"dust",up=(0,-1,0),both=False)  # dust splashed up the wall
    return o.done(col)

def store(col, ox, oy):
    s=B("Store"); z0=gz(ox,oy)
    s.box((5,4,2.6),(ox,oy,z0+1.3),"block",bottom=False)
    for z in (0.225*k for k in range(1,11)):
        s.strip((ox-2.5,oy-2.01,z0+z),(ox+2.5,oy-2.01,z0+z),0.012,"charcoal-mid",up=(0,-1,0))
    s.box((5.8,4.8,0.1),(ox,oy,z0+2.75),"zinc-shade",rx=-0.08)
    s.box((1.6,0.06,2.0),(ox,oy-2.03,z0+1.0),"mesh"); s.box((1.7,0.1,0.1),(ox,oy-2.03,z0+2.05),"charcoal-mid")
    return s.done(col)

def feed_stack(col, ox, oy, rows=3, name="FeedBags"):
    """25 kg woven bags on a pallet: cream with a green band (an invented mark, never a real brand)."""
    b=B(name); z0=gz(ox,oy)
    b.box((1.2,2.0,0.12),(ox,oy,z0+0.06),"timber")
    for r in range(rows):
        for i in range(2):
            for k in range(2):
                x=ox-0.3+i*0.6; y=oy-0.5+k*1.0; z=z0+0.2+r*0.19
                b.box((0.56,0.92,0.18),(x,y,z),"cream",rz=random.uniform(-0.05,0.05))
                b.strip((x-0.27,y,z+0.091),(x+0.27,y,z+0.091),0.22,"bag-green",both=False)
    return b.done(col,bevel=0.03)

def generator_shed(col, ox, oy):
    g=B("GeneratorShed"); z0=gz(ox,oy)
    g.box((2.4,1.8,0.12),(ox,oy,z0+0.06),"block-light")
    for dx in (-1.1,1.1):
        for dy in (-0.8,0.8): g.box((0.08,0.08,2.0),(ox+dx,oy+dy,z0+1.0),"timber",bottom=False)
    g.box((2.8,2.2,0.06),(ox,oy,z0+2.05),"zinc-rust",ry=0.08)
    g.box((1.2,0.7,0.75),(ox,oy,z0+0.5),"bag-green")                                     # the generator, no brand
    g.box((1.22,0.72,0.1),(ox,oy,z0+0.92),"charcoal-mid")
    g.box((0.3,0.05,0.2),(ox+0.3,oy-0.36,z0+0.6),"lamp")                                 # its panel
    g.cyl(0.04,0.04,0.6,(ox-0.5,oy+0.2,z0+1.1),"charcoal",seg=6)                         # exhaust
    return g.done(col)

def water_tank(col, ox, oy):
    """An overhead tank on a steel stand, the farm's water: black plastic, 2,000 litres."""
    t=B("WaterTank"); z0=gz(ox,oy); H=3.2
    for dx in (-0.8,0.8):
        for dy in (-0.8,0.8): t.box((0.1,0.1,H),(ox+dx,oy+dy,z0+H/2),"zinc-shade",bottom=False)
    for z in (1.0,2.1):
        for (a,b_) in (((-0.8,-0.8),(0.8,-0.8)),((0.8,-0.8),(0.8,0.8)),((0.8,0.8),(-0.8,0.8)),((-0.8,0.8),(-0.8,-0.8))):
            t.strip((ox+a[0],oy+a[1],z0+z),(ox+b_[0],oy+b_[1],z0+z),0.06,"zinc-shade",up=(0,0,1))
    t.box((1.9,1.9,0.1),(ox,oy,z0+H+0.05),"zinc-shade")
    t.cyl(0.8,0.78,1.6,(ox,oy,z0+H+0.9),"charcoal",seg=14)
    t.cyl(0.3,0.3,0.12,(ox,oy,z0+H+1.75),"charcoal-mid",seg=10)
    for k in range(4): t.cyl(0.805,0.805,0.03,(ox,oy,z0+H+0.3+k*0.4),"charcoal-mid",seg=14,caps=False,fine=True)  # moulded rings
    t.cyl(0.04,0.04,H+0.2,(ox+0.9,oy,z0+(H+0.2)/2),"block-light",seg=6,fine=True)       # the down pipe
    return t.done(col)

def wheelbarrow(col, ox, oy, rz=0.4):
    w=B("Wheelbarrow"); z0=gz(ox,oy)
    w.cyl(0.4,0.3,0.32,(0,0,0.55),"zinc-rust",seg=8)                                     # the tray
    w.cyl(0.38,0.38,0.02,(0,0,0.72),"zinc-shade",seg=8,caps=False,fine=True)
    w.cyl(0.18,0.18,0.08,(0.6,0,0.18),"charcoal",seg=10,rx=math.pi/2)                   # the wheel
    for sy in (-0.25,0.25):
        w.box((1.5,0.04,0.04),(-0.1,sy,0.45),"timber",ry=0.12)                         # the handles
        w.box((0.04,0.04,0.4),(-0.45,sy,0.2),"zinc-shade")                              # the legs
    o=w.done(col); o.location=(ox,oy,z0); o.rotation_euler=(0,0,rz); return o

def footbath(col, name, ox, oy):
    f=B(name); z0=gz(ox,oy)
    f.box((0.9,1.1,0.1),(ox,oy,z0+0.05),"charcoal-mid")
    f.poly([(ox-0.4,oy-0.5,z0+0.08),(ox+0.4,oy-0.5,z0+0.08),(ox+0.4,oy+0.5,z0+0.08),(ox-0.4,oy+0.5,z0+0.08)],"teal-light",mat=2)
    return f.done(col)

def egg_crates(col, ox, oy):
    e=B("EggCrates"); z0=gz(ox,oy)
    for i in range(2):
        for j in range(1):
            h=random.randint(4,8)
            for k in range(h): e.box((0.3,0.3,0.05),(ox+i*0.34,oy+j*0.34,z0+0.03+k*0.055),"shavings" if (i+j)%2 else "bag-green")
            for a in range(5):
                for b_ in range(6): e.cyl(0.022,0.012,0.05,(ox+i*0.34-0.1+a*0.05,oy+j*0.34-0.12+b_*0.048,z0+0.03+h*0.055+0.025),"egg",seg=5,fine=True)
    return e.done(col,bevel=0.005)

def washing_line(col, ax, ay, bx, by):
    w=B("WashingLine"); za=gz(ax,ay); zb=gz(bx,by)
    for (x,y,z) in ((ax,ay,za),(bx,by,zb)): w.box((0.07,0.07,1.9),(x,y,z+0.95),"timber")
    w.strip((ax,ay,za+1.8),(bx,by,zb+1.8),0.012,"mesh",up=(0,0,1))
    for k,c in enumerate(["cream","brand-teal","comb-red","cream","lamp"]):
        t=(k+1)/6; x=ax+(bx-ax)*t; y=ay+(by-ay)*t; z=za+(zb-za)*t+1.8
        d=Vector((bx-ax,by-ay,0)).normalized()*0.28
        w.poly([(x-d.x,y-d.y,z),(x+d.x,y+d.y,z),(x+d.x,y+d.y,z-0.6),(x-d.x,y-d.y,z-0.55)],c)
    return w.done(col)

def plastic_chair(col, ox, oy, rz):
    """A white monobloc chair, as under every shade tree in Nigeria."""
    c=B("PlasticChair")
    c.box((0.44,0.42,0.04),(0,0,0.44),"cream")
    c.box((0.44,0.04,0.42),(0,-0.2,0.68),"cream",rx=-0.12)
    for dx in (-0.2,0.2):
        for dy in (-0.18,0.18): c.box((0.04,0.04,0.44),(dx,dy,0.22),"cream")
    o=c.done(col,bevel=0.01); o.location=(ox,oy,gz(ox,oy)); o.rotation_euler=(0,0,rz); return o

def boundary(col):
    b=B("Boundary")
    def wall(x0,y0,x1,y1):
        L=math.hypot(x1-x0,y1-y0); ang=math.atan2(y1-y0,x1-x0)
        n=max(1,round(L/3)); step=L/n; dx=(x1-x0)/L; dy=(y1-y0)/L
        for k in range(n+1):
            t=k*step; x=x0+dx*t; y=y0+dy*t; b.box((0.32,0.32,1.95),(x,y,gz(x,y)+0.97),"block",bottom=False,fine=True)
        for k in range(n):
            t=(k+0.5)*step; x=x0+dx*t; y=y0+dy*t; z=gz(x,y)
            b.box((step-0.32,0.22,1.8),(x,y,z+0.9),"block-light",rz=ang,bottom=False,fine=True)
            nx,ny=-dy,dx
            for zz in (0.45,0.9,1.35):
                for sg in (-1,1):
                    p0=(x-dx*(step-0.34)/2+nx*0.112*sg, y-dy*(step-0.34)/2+ny*0.112*sg, z+zz)
                    p1=(x+dx*(step-0.34)/2+nx*0.112*sg, y+dy*(step-0.34)/2+ny*0.112*sg, z+zz)
                    b.strip(p0,p1,0.012,"block",up=(nx*sg,ny*sg,0),both=False)
    wall(-34,-24,-29,-24); wall(-23,-24,34,-24); wall(34,-24,34,38); wall(34,38,-34,38); wall(-34,38,-34,-24)
    z=gz(-26,-24)
    b.box((5.8,0.08,1.9),(-26,-24,z+0.95),"bag-green")                                    # the green steel gate
    for k in range(10): b.strip((-28.6+k*0.58,-24.05,z+0.05),(-28.6+k*0.58,-24.05,z+1.85),0.06,"leaf-dark",up=(0,-1,0))
    return b.done(col)

def trees(col):
    """Savanna trees (neem and shea shapes): four variants, each built once at the origin and placed at
    every spot turned and scaled, so they share their meshes. The big shade tree is its own."""
    rs=random.Random(13)
    def tree(name, h, big=False):
        t=B(name)
        t.cyl(0.32 if big else 0.2,0.13,h,(0,0,h/2),"bark",seg=6)
        for k in range(3 if big else 2):
            a=rs.uniform(0,math.tau); l=rs.uniform(1.2,2.0)
            t.cyl(0.08,0.05,l,(math.cos(a)*l*0.3,math.sin(a)*l*0.3,h-0.2),"bark",seg=5,rz=a,ry=0.75)
        for k in range(4 if big else 3):
            r=rs.uniform(1.7,2.5)*(1.3 if big else 1)
            t.ico(r,(rs.uniform(-1.3,1.3),rs.uniform(-1.3,1.3),h+rs.uniform(0.2,1.2)),rs.choice(["leaf","leaf-dark","leaf"]),scale=(1.35,1.35,0.5),sub=1,jitter=0.18)
        return t.done(col,bevel=0)
    variants=[tree(f"TreeMesh_{k}", rs.uniform(3.6,5.2)) for k in range(4)]
    for v in variants: v.hide_render=True; v.hide_viewport=True
    spots=[(-40,-30),(44,-6),(36,30),(-45,35),(25,45),(-8,-34),(50,0),(-55,5),(15,-40),(-30,50),(66,-20),(-60,-50),(28,40),(44,14),(-48,-8),(10,52),(-15,48),(55,48),(-65,25),(40,-52),(-35,-55),(70,15),(-70,-20)]
    spots+=[(rs.uniform(-75,75),rs.uniform(48,75)) for _ in range(12)]
    for i,(x,y) in enumerate(spots):
        o=bpy.data.objects.new(f"Tree{i:02d}", variants[i%4].data); col.objects.link(o)
        o.location=(x,y,gz(x,y)); o.rotation_euler=(0,0,rs.uniform(0,math.tau)); o.scale=[rs.uniform(0.85,1.15)]*3
    big=tree("ShadeTree", 6.5, big=True); big.location=(-22,-20,gz(-22,-20))
    for v in variants: bpy.data.objects.remove(v, do_unlink=True)

# ---------------------------------------------------------------- build it
site=collection("Site"); life=collection("Life"); scat=collection("Scatter")
ground(site); scatter_ground(scat)
office(site,-14,-16); store(site,-14,22); boundary(site); trees(site)
house("HouseA",0,0,curtains={10:0.55,11:0.9,0:0.3},seed=1)
house("HouseB",0,14,curtains={5:0.5,6:0.5},seed=2)
feed_stack(life,-10.7,20.4); feed_stack(life,-17.4,19.6,rows=2,name="FeedBags2")
generator_shed(life,-24,26); water_tank(life,24,26)
wheelbarrow(life,-12.6,17.6); footbath(life,"FootbathA",-19.2,0); footbath(life,"FootbathB",-19.2,14)
egg_crates(life,-11.4,-12.2); washing_line(life,-19,-20,-25,-17); plastic_chair(life,-20.5,-21.2,2.4)

tris=0
for o in sc.objects:
    if o.type=="MESH": tris+=sum(len(p.vertices)-2 for p in o.data.polygons)
print("objects",len(sc.objects),"triangles",tris)
