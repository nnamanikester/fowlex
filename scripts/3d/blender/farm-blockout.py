# The 9.7 blockout of the Fowlex farm: two long open-sided houses, the office, the store, a pickup,
# the boundary wall and savanna, every face UV-mapped to one swatch of the palette atlas. Run it in
# Blender (through the Blender MCP or the Scripting tab) with ATLAS_PATH set first:
#
#   ATLAS_PATH = "/path/to/fowlex/design/site/palette.png"
#   exec(open("/path/to/fowlex/scripts/3d/blender/farm-blockout.py").read())
#
# It builds into a scene called "Farm", replacing what is there. PAL must match PALETTE's order in
# src/lib/3d/palette.ts. It is a blockout for the mood frames, not the 9.8 kit.
import bpy, bmesh, math, random
from mathutils import Vector, Matrix
random.seed(3)
PAL=["charcoal","charcoal-mid","comb-red","cream","brand-teal","teal-light","laterite-deep","laterite","laterite-light","dust","litter","shavings","feed","leaf-dark","leaf","dry-grass","bark","zinc","zinc-shade","zinc-rust","block","block-light","timber","mesh","tarpaulin","broiler","layer-brown","beak","egg","bag-green","sky-noon","lamp"]
def uv(name):
    i=PAL.index(name); c=i%8; r=i//8
    return ((c+.5)/8, 1-(r+.5)/4)
sc=bpy.data.scenes.get("Farm") or bpy.data.scenes.new("Farm")
bpy.context.window.scene=sc
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
img=bpy.data.images.load(ATLAS_PATH, check_existing=True); img.reload()
mat=bpy.data.materials.get("Palette") or bpy.data.materials.new("Palette")
mat.use_nodes=True; nt=mat.node_tree
bsdf=next(n for n in nt.nodes if n.type=="BSDF_PRINCIPLED")
tex=next((n for n in nt.nodes if n.type=="TEX_IMAGE"),None) or nt.nodes.new("ShaderNodeTexImage")
tex.image=img; tex.interpolation="Closest"
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value=0.9
class B:
    def __init__(s,name): s.bm=bmesh.new(); s.name=name; s.uvl=s.bm.loops.layers.uv.new("UVMap")
    def paint(s, faces, color):
        u=uv(color)
        for f in faces:
            for l in f.loops: l[s.uvl].uv=u
    def _fin(s, vs, color, rot=0, loc=(0,0,0), rx=0, ry=0):
        if rx: bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Matrix.Rotation(rx,3,'X'),verts=vs)
        if ry: bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Matrix.Rotation(ry,3,'Y'),verts=vs)
        if rot: bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Matrix.Rotation(rot,3,'Z'),verts=vs)
        bmesh.ops.translate(s.bm,vec=loc,verts=vs)
        s.paint({f for v in vs for f in v.link_faces}, color)
    def box(s, size, loc, color, rot=0, rx=0):
        vs=bmesh.ops.create_cube(s.bm,size=1)["verts"]; bmesh.ops.scale(s.bm,vec=size,verts=vs); s._fin(vs,color,rot,loc,rx)
    def cyl(s, r1, r2, depth, loc, color, seg=8, rot=0, ry=0):
        vs=bmesh.ops.create_cone(s.bm,cap_ends=True,segments=seg,radius1=r1,radius2=r2,depth=depth)["verts"]; s._fin(vs,color,rot,loc,0,ry)
    def ico(s, radius, loc, color, scale=(1,1,1), sub=1, jitter=.1):
        vs=bmesh.ops.create_icosphere(s.bm,subdivisions=sub,radius=radius)["verts"]
        bmesh.ops.scale(s.bm,vec=scale,verts=vs)
        for v in vs: v.co+=Vector((random.uniform(-1,1),random.uniform(-1,1),random.uniform(-.5,.5)))*radius*jitter
        s._fin(vs,color,0,loc)
    def quad(s, pts, color):
        vs=[s.bm.verts.new(p) for p in pts]; f=s.bm.faces.new(vs); s.paint([f],color)
    def done(s):
        me=bpy.data.meshes.new(s.name); s.bm.to_mesh(me); s.bm.free()
        for p in me.polygons: p.use_smooth=False
        me.materials.append(mat)
        o=bpy.data.objects.new(s.name,me); sc.collection.objects.link(o); return o

# ---- ground
g=B("Ground")
g.box((160,160,0.2),(0,0,-0.1),"laterite")
g.box((4.5,160,0.02),(-26,0,0.01),"dust")
g.box((22,4,0.02),(-14,-9,0.012),"laterite-light")
for i in range(260):
    x=random.uniform(-80,80); y=random.uniform(-80,80)
    inside=-34<x<34 and -24<y<38
    if inside and random.random()<0.75: continue
    if x>20 and y<-15 and True: continue
    col=random.choice(["dry-grass","dry-grass","dry-grass","leaf","laterite-deep"] if not inside else ["laterite-deep","laterite-light","dust"])
    g.box((random.uniform(1.5,6),random.uniform(1.5,6),0.05),(x,y,0.02+random.random()*0.01),col,rot=random.random()*3)
g.done()

# ---- houses
def house(name, ox, oy, L=36, W=9, birds="broiler"):
    h=B(name); wall=0.9; eave=2.6; ridge=4.1; over=0.9
    slope=(ridge-eave)/(W/2)
    h.box((L,W,0.06),(ox,oy,0.03),"litter")
    for sg in (-1,1):
        h.box((L,0.22,wall),(ox,oy+sg*W/2,wall/2),"block")
        h.box((L,0.24,0.05),(ox,oy+sg*W/2,wall+0.02),"block-light")
        x=ox+sg*L/2
        h.box((0.22,W,eave),(x,oy,eave/2),"block-light")
        h.quad([(x+sg*0.11,oy-W/2,eave),(x+sg*0.11,oy+W/2,eave),(x+sg*0.11,oy,ridge)],"block-light")
        h.quad([(x-sg*0.11,oy+W/2,eave),(x-sg*0.11,oy-W/2,eave),(x-sg*0.11,oy,ridge)],"block-light")
        for k in (-1,1): h.box((0.3,0.6,0.5),(x+sg*0.05,oy+k*2.2,eave-0.6),"mesh")  # gable vents
    h.box((0.12,1.3,2.1),(ox-L/2-0.12,oy,1.05),"timber")
    n=12
    for i in range(n+1):
        x=ox-L/2+i*L/n
        for sg in (-1,1): h.box((0.12,0.12,eave-wall),(x,oy+sg*W/2,wall+(eave-wall)/2),"timber")
    for sg in (-1,1):
        y=oy+sg*W/2
        for k in range(int(L/0.6)):
            h.box((0.025,0.025,eave-wall),(ox-L/2+0.3+k*0.6,y+sg*0.03,wall+(eave-wall)/2),"mesh")
        for z in (wall+0.42,wall+0.85,wall+1.28):
            h.box((L,0.025,0.025),(ox,y+sg*0.03,z),"mesh")
        h.cyl(0.13,0.13,L,(ox,y+sg*0.12,eave-0.15),"tarpaulin",seg=6,ry=math.pi/2)
        # one bay's curtain let down on the sunny side
        if sg<0: h.box((L/n*2,0.04,eave-wall-0.2),(ox+L/2-L/n,y-0.1,wall+(eave-wall)/2),"tarpaulin")
    for sg,col in ((-1,"zinc"),(1,"zinc-shade")):
        lo=eave-over*slope
        p=[(ox-L/2-over,oy+sg*(W/2+over),lo),(ox+L/2+over,oy+sg*(W/2+over),lo),(ox+L/2+over,oy,ridge),(ox-L/2-over,oy,ridge)]
        if sg>0: p=p[::-1]
        h.quad(p,col)
        th=[(x,y,z-0.06) for x,y,z in p][::-1]; h.quad(th,"zinc-shade")
        run=(W/2+over)/math.cos(math.atan(slope))
        for k in range(int((L+2*over)/0.45)):
            x=ox-L/2-over+0.2+k*0.45
            h.box((0.06,run,0.035),(x,oy+sg*(W/2+over)/2,(lo+ridge)/2+0.02),"zinc-shade" if sg<0 else "charcoal-mid",rx=-sg*math.atan(slope))
        for k in range(4):
            x=ox-L/2+random.uniform(2,L-4)
            h.box((random.uniform(1.5,3.5),random.uniform(0.8,2.2),0.012),(x,oy+sg*(W/4+random.uniform(-1,1)),(lo+ridge)/2+0.045),"zinc-rust",rx=-sg*math.atan(slope))
    h.box((L+2*over,0.25,0.12),(ox,oy,ridge+0.03),"zinc-shade")
    # feeders and drinkers inside
    for i in range(6):
        for j in (-1,0,1):
            x=ox-L/2+3+i*6; y=oy+j*2.6
            h.cyl(0.32,0.32,0.08,(x,y,0.12),"comb-red",seg=10)
            h.cyl(0.13,0.13,0.55,(x,y,0.45),"comb-red",seg=8)
            h.cyl(0.004,0.004,eave-0.7,(x,y,0.7+(eave-0.7)/2),"mesh",seg=3)
            h.cyl(0.22,0.05,0.22,(x+3,y+1.3,0.25),"comb-red",seg=10)
    # birds as low blobs
    for i in range(160):
        x=ox+random.uniform(-L/2+1,L/2-1); y=oy+random.uniform(-W/2+0.6,W/2-0.6)
        col=birds
        h.ico(0.17,(x,y,0.2),col,scale=(1.2,0.8,0.8),sub=0,jitter=0.05)
        h.box((0.06,0.06,0.07),(x+0.2,y,0.33),"comb-red")
    return h.done()
house("HouseA",0,0,birds="broiler")
house("HouseB",0,14,birds="layer-brown")

# ---- office and store (block, zinc, teal door, veranda)
o=B("Office")
o.box((8,5,2.8),(-14,-16,1.4),"block-light")
o.box((8.8,6.2,0.12),(-14,-16.3,3.0),"zinc",rx=0.08)
o.box((1.0,0.08,2.1),(-15.5,-13.47,1.05),"brand-teal")
for x in (-12.5,-11.2): o.box((0.9,0.06,0.9),(x,-13.47,1.6),"charcoal-mid")
o.box((0.9,0.06,0.9),(-17.5,-13.47,1.6),"charcoal-mid")
# store with feed bags
o.box((5,4,2.6),(-14,22,1.3),"block")
o.box((5.8,4.8,0.12),(-14,22,2.75),"zinc-shade",rx=-0.08)
o.box((1.6,0.06,2.0),(-14,19.97,1.0),"mesh")
for i in range(4):
    for j in range(3):
        for k in range(3-j):
            o.box((0.5,0.75,0.16),(-11.3+i*0.6,19.5+k*0.0,0.08+j*0.17),"cream")
            o.box((0.51,0.2,0.165),(-11.3+i*0.6,19.5,0.08+j*0.17),"bag-green")
o.done()

# ---- egg crates and a pickup
e=B("Crates")
for i in range(3):
    for j in range(5):
        e.box((0.3,0.3,0.05),(-11+i*0.34,-12.2,0.03+j*0.055),"shavings")
        if j==4:
            for a in range(5):
                for b_ in range(6): e.ico(0.022,(-11.12+i*0.34+a*0.055,-12.32+b_*0.048,0.31),"egg",scale=(1,1,1.3),sub=0)
e.done()
p=B("Pickup")
px,py=-21,-5
p.box((4.9,1.8,0.7),(px,py,0.75),"brand-teal")
p.box((1.9,1.75,0.75),(px-0.9,py,1.45),"brand-teal")
p.box((0.08,1.5,0.55),(px+0.08,py,1.45),"charcoal-mid")
p.box((0.08,1.5,0.45),(px-1.82,py,1.45),"charcoal-mid",)
p.box((2.2,1.7,0.05),(px+1.3,py,1.12),"charcoal-mid")
for i in range(3):
    for j in range(2): p.box((0.4,0.5,0.35),(px+0.6+i*0.5,py-0.35+j*0.7,1.3),"bag-green" if (i+j)%2 else "comb-red")
ob=p.done()
for v in ob.data.vertices: pass
# wheels: rotate cylinders on X — done by remaking wheels separately
w=B("Wheels")
for dx in (-1.6,1.5):
    for dy in (-0.92,0.92):
        vs=bmesh.ops.create_cone(w.bm,cap_ends=True,segments=10,radius1=0.38,radius2=0.38,depth=0.25)["verts"]
        bmesh.ops.rotate(w.bm,cent=(0,0,0),matrix=Matrix.Rotation(math.pi/2,3,'X'),verts=vs)
        w._fin(vs,"charcoal",0,(px+dx,py+dy,0.38))
w.done()
# remove the wrong-oriented wheel cylinders inside pickup: rebuild pickup w/o them is simpler; they are hidden inside wheels anyway

# ---- trees: neem/shea-like crowns, baobab-ish one
t=B("Trees")
spots=[(-40,-30),(44,-6),(36,30),(-45,35),(25,45),(-8,-34),(50,0),(-55,5),(15,-40),(-30,50),(66,-20),(-60,-50),(-22,-20),(28,40),(44,14),(-48,-8),(10,52),(-15,48),(55,48),(-65,25),(40,-52),(-35,-55),(70,15),(-70,-20)]
spots+=[(random.uniform(-90,90),random.uniform(45,90)) for _ in range(14)]
for (x,y) in spots:
    hgt=random.uniform(3,5.5) if (x,y)!=(-22,-20) else 6.5
    t.cyl(0.25,0.18,hgt,(x,y,hgt/2),"bark",seg=6)
    for k in range(3):
        t.ico(random.uniform(2,3),(x+random.uniform(-1.2,1.2),y+random.uniform(-1.2,1.2),hgt+random.uniform(0.5,1.5)),random.choice(["leaf","leaf-dark","leaf"]),scale=(1.3,1.3,0.6),sub=1,jitter=0.15)
for i in range(30):
    x=random.uniform(-80,80); y=random.uniform(-80,80)
    if -35<x<30 and -25<y<35: continue
    if x>15 and y<-15: continue  # keep the camera's foreground clear
    t.ico(random.uniform(0.6,1.4),(x,y,0.4),random.choice(["leaf","dry-grass","leaf-dark"]),scale=(1.4,1.4,0.7),sub=1,jitter=0.2)
t.done()
# boundary wall with gate
bw=B("Boundary")
for (x0,y0,x1,y1) in [(-34,-24,34,-24),(34,-24,34,38),(34,38,-34,38),(-34,38,-34,-24)]:
    L=math.hypot(x1-x0,y1-y0); ang=math.atan2(y1-y0,x1-x0)
    if y0==y1==-24: 
        for (a,b2) in ((-34,-29),(-23,34)):
            bw.box((b2-a,0.22,1.8),((a+b2)/2,-24,0.9),"block-light")
        bw.box((5.8,0.08,1.9),(-26,-24,0.95),"bag-green")
        continue
    bw.box((L,0.22,1.8),((x0+x1)/2,(y0+y1)/2,0.9),"block-light",rot=ang)
bw.done()
print("built", len(sc.objects))
