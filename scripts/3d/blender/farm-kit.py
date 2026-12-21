# The 9.8 farm kit (public/3d/farm.glb): two long houses built from 3 m bays that snap together, their
# gable ends, the ground, road, office, store with feed bags, boundary wall and gate, and savanna trees.
# Every face is UV-mapped to one swatch of the palette atlas (src/lib/3d/palette.ts; PAL below must
# match its order). Builds into a scene called "Kit", replacing what is there. Then run bake.py and
# export.py (docs/marketing-3d.md, "The farm kit"):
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
for m in [m for m in bpy.data.meshes if m.users==0]: bpy.data.meshes.remove(m)
img=bpy.data.images.load(ATLAS_PATH, check_existing=True); img.reload()
mat=bpy.data.materials.get("Palette") or bpy.data.materials.new("Palette")
mat.use_nodes=True; nt=mat.node_tree
bsdf=next(n for n in nt.nodes if n.type=="BSDF_PRINCIPLED")
tex=next((n for n in nt.nodes if n.type=="TEX_IMAGE"),None) or nt.nodes.new("ShaderNodeTexImage")
tex.image=img; tex.interpolation="Closest"
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value=0.9
root_col=sc.collection
def collection(name):
    c=bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in root_col.children: root_col.children.link(c)
    for o in list(c.objects): bpy.data.objects.remove(o, do_unlink=True)
    return c
class B:
    def __init__(s,name): s.bm=bmesh.new(); s.name=name; s.uvl=s.bm.loops.layers.uv.new("UVMap")
    def paint(s, faces, color):
        u=uv(color)
        for f in faces:
            for l in f.loops: l[s.uvl].uv=u
    def _fin(s, vs, color, rz=0, loc=(0,0,0), rx=0, ry=0):
        for ang,ax in ((rx,'X'),(ry,'Y'),(rz,'Z')):
            if ang: bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Matrix.Rotation(ang,3,ax),verts=vs)
        bmesh.ops.translate(s.bm,vec=loc,verts=vs)
        s.paint({f for v in vs for f in v.link_faces}, color)
    def box(s, size, loc, color, rz=0, rx=0, ry=0, bottom=True):
        r=bmesh.ops.create_cube(s.bm,size=1); vs=r["verts"]; bmesh.ops.scale(s.bm,vec=size,verts=vs)
        if not bottom:  # drop the hidden bottom face
            low=[f for f in {f for v in vs for f in v.link_faces} if f.normal.z<-0.9]
            bmesh.ops.delete(s.bm,geom=low,context='FACES_ONLY')
            vs=[v for v in vs if v.is_valid]
        s._fin(vs,color,rz,loc,rx,ry)
    def cyl(s, r1, r2, depth, loc, color, seg=8, rz=0, rx=0, ry=0, caps=True):
        vs=bmesh.ops.create_cone(s.bm,cap_ends=caps,segments=seg,radius1=r1,radius2=r2,depth=depth)["verts"]; s._fin(vs,color,rz,loc,rx,ry)
    def ico(s, radius, loc, color, scale=(1,1,1), sub=1, jitter=.1):
        vs=bmesh.ops.create_icosphere(s.bm,subdivisions=sub,radius=radius)["verts"]
        bmesh.ops.scale(s.bm,vec=scale,verts=vs)
        for v in vs: v.co+=Vector((random.uniform(-1,1),random.uniform(-1,1),random.uniform(-.5,.5)))*radius*jitter
        s._fin(vs,color,0,loc)
    def poly(s, pts, color):
        vs=[s.bm.verts.new(p) for p in pts]; f=s.bm.faces.new(vs); s.paint([f],color); return f
    def done(s, col, loc=(0,0,0)):
        bmesh.ops.remove_doubles(s.bm, verts=s.bm.verts, dist=0.0001)
        me=bpy.data.meshes.new(s.name); s.bm.to_mesh(me); s.bm.free()
        for p in me.polygons: p.use_smooth=False
        me.materials.append(mat)
        o=bpy.data.objects.new(s.name,me); col.objects.link(o); o.location=loc; return o

# ---------------- dimensions (from the 9.7 blockout)
BAY=3.0; W=9.0; WALL=0.9; EAVE=2.6; RIDGE=4.1; OVER=0.9; SLOPE=(RIDGE-EAVE)/(W/2)
ANG=math.atan(SLOPE)

def bay(name, col, loc, feeders=True, curtain=False):
    """One 3 m bay of a house, centred on its own origin, x along the house."""
    b=B(name); L=BAY
    b.box((L,W,0.06),(0,0,0.03),"litter",bottom=False)
    for sg in (-1,1):
        y=sg*W/2
        b.box((L,0.22,WALL),(0,y,WALL/2),"block",bottom=False)
        b.box((L,0.26,0.05),(0,y,WALL+0.025),"block-light",bottom=False)
        b.box((0.12,0.12,EAVE-WALL),(-L/2+0.06,y,WALL+(EAVE-WALL)/2),"timber",bottom=False)  # one post per bay; the next bay's closes it
        for k in range(5): b.box((0.025,0.025,EAVE-WALL-0.05),(-L/2+0.3+k*0.6,y+sg*0.04,WALL+(EAVE-WALL)/2),"mesh",bottom=False)
        for z in (WALL+0.45,WALL+0.95,WALL+1.45): b.box((L,0.025,0.025),(0,y+sg*0.04,z),"mesh")
        b.box((L,0.1,0.1),(0,y,EAVE-0.05),"timber")  # wall plate
        b.cyl(0.13,0.13,L,(0,y+sg*0.16,EAVE-0.22),"tarpaulin",seg=6,ry=math.pi/2,caps=False)
        if curtain and sg<0: b.box((L,0.04,EAVE-WALL-0.3),(0,y-0.12,WALL+(EAVE-WALL)/2-0.05),"tarpaulin")
        # roof: one slab per side, ribs, an underside
        lo=EAVE-OVER*SLOPE; out=W/2+OVER
        top=[(-L/2,sg*out,lo),(L/2,sg*out,lo),(L/2,0,RIDGE),(-L/2,0,RIDGE)]
        if sg>0: top=top[::-1]
        b.poly(top,"zinc" if sg<0 else "zinc-shade")
        b.poly([(x,y_,z-0.05) for x,y_,z in top][::-1],"zinc-shade")
        run=out/math.cos(ANG)
        for k in range(6): b.box((0.05,run,0.035),(-L/2+0.25+k*0.5,sg*out/2,(lo+RIDGE)/2+0.018),"zinc-shade" if sg<0 else "charcoal-mid",rx=-sg*ANG)
        if random.random()<0.35:
            yy=random.uniform(1.4,3.6)  # on the slope: its height there, above the ribs
            b.box((random.uniform(0.8,2.2),random.uniform(0.8,2.0),0.01),(random.uniform(-0.6,0.6),sg*yy,RIDGE-yy*SLOPE+0.05),"zinc-rust",rx=-sg*ANG)
    # rafter pair and the ridge cap
    for sg in (-1,1):
        b.box((0.08,W/2/math.cos(ANG),0.12),(-L/2+0.06,sg*W/4,(EAVE+RIDGE)/2-0.08),"timber",rx=-sg*ANG)
    b.box((L,0.3,0.1),(0,0,RIDGE+0.04),"zinc-shade")
    if feeders:
        for j in (-1,0,1):
            y=j*2.6; x=-0.4
            b.cyl(0.3,0.3,0.06,(x,y,0.11),"comb-red",seg=10)            # pan
            b.cyl(0.11,0.11,0.5,(x,y,0.39),"comb-red",seg=8)             # tube
            b.cyl(0.17,0.11,0.06,(x,y,0.67),"comb-red",seg=8)            # lid
            b.cyl(0.006,0.006,EAVE-0.95,(x,y,0.7+(EAVE-0.7)/2),"mesh",seg=3,caps=False)
            xd=0.9; yd=y+1.3
            b.cyl(0.24,0.05,0.2,(xd,yd,0.3),"comb-red",seg=10)           # bell drinker
            b.cyl(0.26,0.26,0.04,(xd,yd,0.2),"comb-red",seg=10)
            b.cyl(0.006,0.006,EAVE-0.6,(xd,yd,0.4+(EAVE-0.4)/2),"mesh",seg=3,caps=False)
    return b.done(col,loc)

def gable(name, col, loc, sg, door=False):
    """A gable wall facing -x (sg=-1) or +x (sg=1), centred on the house's end."""
    g=B(name); t=0.22
    g.box((t,W,EAVE),(0,0,EAVE/2),"block-light",bottom=False)
    for side in (1,-1):
        x=side*t/2
        p=[(x,-W/2,EAVE),(x,W/2,EAVE),(x,0,RIDGE)]
        if side<0: p=p[::-1]
        g.poly(p,"block-light")
    g.poly([(t/2,W/2,EAVE),(-t/2,W/2,EAVE),(-t/2,0,RIDGE),(t/2,0,RIDGE)],"block-light")
    g.poly([(-t/2,-W/2,EAVE),(t/2,-W/2,EAVE),(t/2,0,RIDGE),(-t/2,0,RIDGE)],"block-light")
    for k in (-1,1): g.box((0.06,0.7,0.5),(sg*0.12,k*1.6,EAVE+0.3),"mesh")
    g.box((0.05,W+0.06,0.12),(sg*0.12,0,0.06),"block")   # plinth line
    if door:
        g.box((0.08,1.3,2.1),(sg*0.13,0,1.05),"timber")
        g.box((0.09,0.06,2.1),(sg*0.14,0,1.05),"bark")
    # roof closes over the gable: the overhang beyond the last bay
    lo=EAVE-OVER*SLOPE; out=W/2+OVER
    for s2 in (-1,1):
        top=[(-0.3,s2*out,lo),(0.3,s2*out,lo),(0.3,0,RIDGE),(-0.3,0,RIDGE)]
        if s2>0: top=top[::-1]
        g.poly([(x+sg*0.2,y,z) for x,y,z in top],"zinc" if s2<0 else "zinc-shade")
    return g.done(col,loc)

def house(prefix, ox, oy, bays=12, curtain_bays=(10,11)):
    col=collection(prefix)
    L=bays*BAY
    for i in range(bays):
        bay(f"{prefix}_Bay{i:02d}", col, (ox-L/2+BAY/2+i*BAY, oy, 0), curtain=i in curtain_bays)
    gable(f"{prefix}_GableWest", col, (ox-L/2-0.11, oy, 0), -1, door=True)
    gable(f"{prefix}_GableEast", col, (ox+L/2+0.11, oy, 0), 1)
    return col

def ground(col):
    """A low-poly patchwork of laterite, dust and dry grass; subdivided so the lightmap has room."""
    g=B("Ground"); N=40; S=4.0; half=N*S/2
    vs={}
    for i in range(N+1):
        for j in range(N+1):
            x=-half+i*S; y=-half+j*S
            z=0 if abs(x)<44 and abs(y)<38 else noise.noise(Vector((x/30,y/30,0)))*1.2+0.3*((abs(x)>60) or (abs(y)>60))
            vs[i,j]=g.bm.verts.new((x,y,z))
    for i in range(N):
        for j in range(N):
            x=-half+(i+.5)*S; y=-half+(j+.5)*S
            inside=abs(x)<34 and abs(y-7)<31
            n=noise.noise(Vector((x/18,y/18,1)))
            if inside: col_=("laterite-light" if n>0.25 else "laterite-deep" if n<-0.35 else "laterite")
            else: col_=("dry-grass" if n>0.1 else "leaf" if n<-0.45 else "laterite")
            f=g.bm.faces.new((vs[i,j],vs[i+1,j],vs[i+1,j+1],vs[i,j+1])); g.paint([f],col_)
    o=g.done(col)
    # the road and the yard track: their own object, so they don't overlap the ground in its lightmap
    r=B("Road")
    r.box((4.5,N*S,0.03),(-26,0,0.015),"dust",bottom=False)
    r.box((30,4,0.03),(-12,-9,0.02),"dust",bottom=False)
    r.done(col)
    return o

def office(col, ox, oy):
    o=B("Office")
    o.box((8,5,2.8),(ox,oy,1.4),"block-light",bottom=False)
    o.box((8.8,6.4,0.1),(ox,oy-0.2,3.0),"zinc",rx=0.08)
    o.box((8.8,0.6,0.1),(ox,oy-3.1,2.7),"zinc-shade")   # veranda lip
    for x in (-3.6,0,3.6): o.box((0.15,0.15,2.6),(ox+x,oy-3.1,1.3),"timber",bottom=False)
    o.box((8.4,1.6,0.08),(ox,oy-3.0,0.04),"block",bottom=False)  # veranda slab
    o.box((1.0,0.08,2.1),(ox-1.5,oy-2.53,1.05),"brand-teal")
    for x in (1.5,2.9,-3.2): o.box((0.9,0.06,0.9),(ox+x,oy-2.53,1.6),"charcoal-mid")
    for x in (1.5,2.9,-3.2):
        for k in range(3): o.box((0.9,0.07,0.03),(ox+x,oy-2.55,1.3+k*0.3),"mesh")
    return o.done(col)

def store(col, ox, oy):
    s=B("Store")
    s.box((5,4,2.6),(ox,oy,1.3),"block",bottom=False)
    s.box((5.8,4.8,0.1),(ox,oy,2.75),"zinc-shade",rx=-0.08)
    s.box((1.6,0.06,2.0),(ox,oy-2.03,1.0),"mesh")
    s.box((1.7,0.1,0.1),(ox,oy-2.03,2.05),"charcoal-mid")
    # bags on a pallet by the door, 25 kg woven: cream with a green band
    for i in range(2):
        for k in range(4):
            x=ox+2.9; y=oy-1.6+i*0.9; z=0.16+k*0.19
            s.box((0.55,0.85,0.17),(x,y,z),"cream")
            s.box((0.56,0.2,0.172),(x,y,z),"bag-green")
    s.box((1.2,2.0,0.12),(ox+2.9,oy-1.15,0.06),"timber",bottom=False)
    return s.done(col)

def boundary(col):
    b=B("Boundary")
    def wall(x0,y0,x1,y1):
        # pillar-to-pillar panels, so no panel corner sits inside a pillar (that bakes black)
        L=math.hypot(x1-x0,y1-y0); ang=math.atan2(y1-y0,x1-x0)
        n=max(1,round(L/3)); step=L/n; dx=(x1-x0)/L; dy=(y1-y0)/L
        for k in range(n+1):
            t=k*step; b.box((0.32,0.32,1.95),(x0+dx*t,y0+dy*t,0.97),"block",bottom=False)
        for k in range(n):
            t=(k+0.5)*step; b.box((step-0.32,0.22,1.8),(x0+dx*t,y0+dy*t,0.9),"block-light",rz=ang,bottom=False)
    wall(-34,-24,-29,-24); wall(-23,-24,34,-24); wall(34,-24,34,38); wall(34,38,-34,38); wall(-34,38,-34,-24)
    b.box((5.8,0.08,1.9),(-26,-24,0.95),"bag-green")      # the green steel gate
    for k in range(10): b.box((0.05,0.1,1.9),(-28.6+k*0.58,-24,0.95),"leaf-dark")
    return b.done(col)

def trees(col):
    t=B("Trees")
    spots=[(-40,-30),(44,-6),(36,30),(-45,35),(25,45),(-8,-34),(50,0),(-55,5),(15,-40),(-30,50),(66,-20),(-60,-50),(-22,-20),(28,40),(44,14),(-48,-8),(10,52),(-15,48),(55,48),(-65,25),(40,-52),(-35,-55),(70,15),(-70,-20)]
    spots+=[(random.uniform(-75,75),random.uniform(48,75)) for _ in range(12)]
    for (x,y) in spots:
        big=(x,y)==(-22,-20); h=6.5 if big else random.uniform(3.2,5.2)
        t.cyl(0.3 if big else 0.2,0.14,h,(x,y,h/2),"bark",seg=5,caps=False)
        for k in range(2 if not big else 4):
            t.box((0.12,0.12,1.6),(x,y,h-0.4),"bark",rz=random.random()*6,rx=0.6)
            t.ico(random.uniform(1.8,2.6)*(1.3 if big else 1),(x+random.uniform(-1.2,1.2),y+random.uniform(-1.2,1.2),h+random.uniform(0.3,1.1)),random.choice(["leaf","leaf-dark","leaf"]),scale=(1.35,1.35,0.55),sub=1,jitter=0.15)
    for i in range(36):
        x=random.uniform(-78,78); y=random.uniform(-78,78)
        if -36<x<36 and -26<y<40: continue
        t.ico(random.uniform(0.6,1.3),(x,y,0.3),random.choice(["leaf","dry-grass","leaf-dark"]),scale=(1.4,1.4,0.7),sub=0,jitter=0.2)
    return t.done(col)

site=collection("Site")
ground(site); office(site,-14,-16); store(site,-14,22); boundary(site); trees(site)
house("HouseA",0,0); house("HouseB",0,14,curtain_bays=())
tris=0
for o in sc.objects:
    if o.type=="MESH": tris+=sum(len(p.vertices)-2 for p in o.data.polygons)
print("objects",len(sc.objects),"triangles",tris)
