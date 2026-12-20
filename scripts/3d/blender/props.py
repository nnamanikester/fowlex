# The 9.9 props (public/3d/props/*.glb), at real size on the palette atlas, one object each:
# EggTray (paper pulp tray of 30 brown eggs), EggCrate (plastic tray of 30), FeedBag (25 kg woven bag,
# no brand), Feeder (red tube feeder), Drinker (red bell drinker), Pickup (generic single cab, no
# badges). Builds into a scene called "Props", spaced along x.
import bpy, bmesh, math, random
from mathutils import Vector, Euler
random.seed(21)
PAL=["charcoal","charcoal-mid","comb-red","cream","brand-teal","teal-light","laterite-deep","laterite","laterite-light","dust","litter","shavings","feed","leaf-dark","leaf","dry-grass","bark","zinc","zinc-shade","zinc-rust","block","block-light","timber","mesh","tarpaulin","broiler","layer-brown","beak","egg","bag-green","sky-noon","lamp"]
def uv(name):
    i=PAL.index(name); c=i%8; r=i//8
    return ((c+.5)/8, 1-(r+.5)/4)
sc=bpy.data.scenes.get("Props") or bpy.data.scenes.new("Props")
bpy.context.window.scene=sc
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
mat=bpy.data.materials["Palette"]
class B:
    def __init__(s,name): s.bm=bmesh.new(); s.name=name; s.uvl=s.bm.loops.layers.uv.new("UVMap")
    def paint(s,vs,color):
        u=uv(color)
        for f in {f for v in vs for f in v.link_faces}:
            for l in f.loops: l[s.uvl].uv=u
    def _fin(s,vs,color,rot,loc):
        bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Euler(rot).to_matrix(),verts=vs); bmesh.ops.translate(s.bm,vec=loc,verts=vs); s.paint(vs,color)
    def box(s,size,loc,color,rot=(0,0,0)):
        vs=bmesh.ops.create_cube(s.bm,size=1)["verts"]; bmesh.ops.scale(s.bm,vec=size,verts=vs); s._fin(vs,color,rot,loc)
    def cyl(s,r1,r2,d,loc,color,seg=10,rot=(0,0,0),caps=True):
        vs=bmesh.ops.create_cone(s.bm,cap_ends=caps,segments=seg,radius1=r1,radius2=r2,depth=d)["verts"]; s._fin(vs,color,rot,loc)
    def egg(s,loc,h=0.058,color="egg"):
        vs=bmesh.ops.create_uvsphere(s.bm,u_segments=6,v_segments=4,radius=0.5)["verts"]
        bmesh.ops.scale(s.bm,vec=(h*0.75,h*0.75,h),verts=vs); s._fin(vs,color,(0,0,random.random()),loc)
    def done(s,x):
        bmesh.ops.remove_doubles(s.bm,verts=s.bm.verts,dist=1e-5)
        me=bpy.data.meshes.new(s.name); s.bm.to_mesh(me); s.bm.free()
        for p in me.polygons: p.use_smooth=False
        me.materials.append(mat); o=bpy.data.objects.new(s.name,me); sc.collection.objects.link(o); o.location.x=x; return o

def tray(name, color, x, plastic=False):
    """A 30-egg tray: 5 × 6 cups on a 30 cm square, a brown egg in each."""
    t=B(name); P=0.05
    t.box((0.3,0.3,0.012),(0,0,0.006),color)
    for i in range(6):
        for j in range(5):
            cx=-0.125+i*P; cy=-0.1+j*P
            t.cyl(0.024,0.016,0.03 if not plastic else 0.026,(cx,cy,0.025),color,seg=6)   # the cup's wall
            t.egg((cx+random.uniform(-0.002,0.002),cy+random.uniform(-0.002,0.002),0.044))      # sits down in it
    if plastic:  # a thin rim, as the moulded trays have
        for sx,sy,w,d in ((0,0.15,0.3,0.008),(0,-0.15,0.3,0.008),(0.15,0,0.008,0.3),(-0.15,0,0.008,0.3)):
            t.box((w,d,0.02),(sx,sy,0.012),color)
    return t.done(x)
tray("EggTray","shavings",-2.0)
tray("EggCrate","bag-green",-1.55,plastic=True)

bag=B("FeedBag")  # 25 kg: about 85 × 50 cm lying flat, a plump pillow, stitched ends
vs=bmesh.ops.create_cube(bag.bm,size=1)["verts"]; bmesh.ops.scale(bag.bm,vec=(0.5,0.85,0.2),verts=vs)
bmesh.ops.subdivide_edges(bag.bm,edges=list(bag.bm.edges),cuts=3,use_grid_fill=True)
for v in bag.bm.verts:
    fy=max(0.0,1-(abs(v.co.y)/0.425)**2); fx=max(0.0,1-(abs(v.co.x)/0.25)**2)
    v.co.z*=0.25+0.75*(fx*fy)**0.5          # thick in the middle, thin at the seams
    v.co.x*=0.88+0.12*fy; v.co.y*=0.95+0.05*fx
    v.co.z+=0.075
bag.paint(list(bag.bm.verts),"cream")
bag.box((0.4,0.16,0.01),(0,0,0.168),"bag-green")   # the printed band, no brand
for sy in (1,-1): bag.box((0.44,0.025,0.025),(0,sy*0.415,0.075),"shavings")  # stitched ends
bag.done(-0.95)

fd=B("Feeder")  # tube feeder: pan 45 cm across, tube, lid and hanger
fd.cyl(0.225,0.21,0.06,(0,0,0.03),"comb-red",seg=14)
fd.cyl(0.2,0.2,0.012,(0,0,0.045),"feed",seg=14)
for k in range(8): fd.box((0.006,0.17,0.03),(0,0,0.075),"comb-red",rot=(0,0,k*math.pi/8))
fd.cyl(0.09,0.12,0.12,(0,0,0.12),"comb-red",seg=10)
fd.cyl(0.09,0.09,0.32,(0,0,0.34),"comb-red",seg=10)
fd.cyl(0.13,0.09,0.05,(0,0,0.52),"comb-red",seg=10)
fd.cyl(0.006,0.006,0.4,(0,0,0.74),"mesh",seg=4)
fd.done(-0.25)

dr=B("Drinker")  # bell drinker: a red bell over a trough, valve on top, hanging cord
dr.cyl(0.2,0.2,0.04,(0,0,0.02),"comb-red",seg=14)
dr.cyl(0.18,0.18,0.012,(0,0,0.034),"teal-light",seg=14)    # water
dr.cyl(0.16,0.04,0.22,(0,0,0.15),"comb-red",seg=12)
dr.cyl(0.035,0.03,0.06,(0,0,0.29),"charcoal-mid",seg=8)
dr.cyl(0.005,0.005,0.45,(0,0,0.54),"mesh",seg=4)
dr.done(0.35)

pk=B("Pickup")  # generic single-cab pickup, about 5 × 1.8 m: teal, no badges or logos
L=5.0
pk.box((L,1.76,0.55),(0,0,0.72),"brand-teal")              # lower body
pk.box((1.5,1.7,0.62),(0.65,0,1.3),"brand-teal")           # cab
pk.box((0.05,1.5,0.5),(1.38,0,1.32),"charcoal-mid",rot=(0,-0.35,0))  # windscreen
pk.box((0.05,1.5,0.4),(-0.08,0,1.32),"charcoal-mid")      # rear window
for sy in (1,-1): pk.box((0.9,0.03,0.4),(0.7,sy*0.86,1.32),"charcoal-mid")  # side windows
pk.box((0.9,1.6,0.06),(1.95,0,1.0),"brand-teal",rot=(0,0.06,0))  # bonnet
pk.box((0.06,1.6,0.3),(2.48,0,0.78),"charcoal")             # grille, plain
for sy in (1,-1): pk.box((0.05,0.28,0.14),(2.5,sy*0.62,0.92),"lamp")  # headlamps
pk.box((0.15,1.8,0.12),(2.5,0,0.52),"zinc-shade")           # bumper
pk.box((2.3,1.62,0.05),(-1.3,0,1.0),"charcoal-mid")         # bed floor
for sy in (1,-1): pk.box((2.3,0.06,0.4),(-1.3,sy*0.84,1.2),"brand-teal")  # bed sides
pk.box((0.06,1.74,0.4),(-2.47,0,1.2),"brand-teal")          # tailgate
for sy in (1,-1): pk.box((0.04,0.2,0.12),(-2.5,sy*0.65,0.92),"comb-red")  # tail lamps
pk.box((0.12,1.8,0.12),(-2.52,0,0.52),"zinc-shade")
for dx in (1.6,-1.5):
    for sy in (1,-1):
        pk.cyl(0.38,0.38,0.24,(dx,sy*0.82,0.38),"charcoal",seg=12,rot=(math.pi/2,0,0))
        pk.cyl(0.2,0.2,0.25,(dx,sy*0.82,0.38),"zinc",seg=8,rot=(math.pi/2,0,0))
        pk.box((0.95,0.12,0.06),(dx,sy*0.84,0.78),"charcoal-mid")   # wheel arch
pk.done(3.5)
print("props", [(o.name, sum(len(p.vertices)-2 for p in o.data.polygons)) for o in sc.objects if o.type=="MESH"])
