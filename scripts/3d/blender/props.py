# The props (public/3d/props/*.glb), at real size on the palette atlas, one object each, detailed in
# 9.9b part E to stand beside the birds and the egg: EggTray (a moulded paper pulp tray of 30 brown
# eggs), EggCrate (a green plastic tray of 30), FeedBag (a 25 kg woven bag lying flat, no brand),
# Feeder (a red tube feeder: pan, grill, tube, lid, hanger), Drinker (a red bell drinker over its
# trough) and Pickup (a generic single cab cut from a side profile, no badges). Faceted like the
# birds: real silhouettes from lathed profiles, moulded height fields and bevelled edges, flat shaded.
# Builds into a scene called "Props", spaced along x. Needs the "Palette" material (birds.py or
# farm-kit.py makes it from ATLAS_PATH); then bake-objects.py and export-animated.py, one file each.
import bpy, bmesh, math, random
from mathutils import Vector, Euler, Matrix
random.seed(21)
PAL=["charcoal","charcoal-mid","comb-red","cream","brand-teal","teal-light","laterite-deep","laterite","laterite-light","dust","litter","shavings","feed","leaf-dark","leaf","dry-grass","bark","zinc","zinc-shade","zinc-rust","block","block-light","timber","mesh","tarpaulin","broiler","layer-brown","beak","egg","bag-green","sky-noon","lamp"]
def uv(name):
    i=PAL.index(name); c=i%8; r=i//8
    return ((c+.5)/8, 1-(r+.5)/4)
sc=bpy.data.scenes.get("Props") or bpy.data.scenes.new("Props")
bpy.context.window.scene=sc
for o in list(sc.objects): bpy.data.objects.remove(o, do_unlink=True)
for m in [m for m in bpy.data.meshes if m.users==0]: bpy.data.meshes.remove(m)
mat=bpy.data.materials["Palette"]

class B:
    """One prop's mesh, built part by part; each part painted one palette colour."""
    def __init__(s,name): s.bm=bmesh.new(); s.name=name; s.uvl=s.bm.loops.layers.uv.new("UVMap")
    def paint_faces(s,faces,color):
        u=uv(color)
        for f in faces:
            for l in f.loops: l[s.uvl].uv=u
    def paint(s,vs,color): s.paint_faces({f for v in vs for f in v.link_faces},color)
    def place(s,vs,rot=(0,0,0),loc=(0,0,0),scale=None):
        if scale: bmesh.ops.scale(s.bm,vec=scale,verts=vs)
        bmesh.ops.rotate(s.bm,cent=(0,0,0),matrix=Euler(rot).to_matrix(),verts=vs); bmesh.ops.translate(s.bm,vec=loc,verts=vs)
    def box(s,size,loc,color,rot=(0,0,0),bevel=0.0,taper=None):
        """A box; bevel rounds its edges (metres); taper=(sy, sz) narrows its top (y) or its front (z)."""
        vs=bmesh.ops.create_cube(s.bm,size=1)["verts"]
        if taper:
            for v in vs:
                if v.co.z>0: v.co.y*=taper
        bmesh.ops.scale(s.bm,vec=size,verts=vs)
        if bevel: vs=s._bevel(vs,bevel)
        s.paint(vs,color); s.place(vs,rot,loc); return vs
    def _bevel(s,vs,width,segments=1):
        edges=list({e for v in vs for e in v.link_edges})
        out=bmesh.ops.bevel(s.bm,geom=list(vs)+edges,offset=width,segments=segments,affect="EDGES",profile=0.5,clamp_overlap=True)
        return s._linked([v for v in vs if v.is_valid]+list(out["verts"]))
    def _linked(s,seed):
        """Every vertex joined to these (a part's whole mesh, after an operation replaced some)."""
        seen=set(); todo=[v for v in seed if v.is_valid]
        while todo:
            v=todo.pop()
            if v in seen: continue
            seen.add(v); todo.extend(e.other_vert(v) for e in v.link_edges)
        return list(seen)
    def lathe(s,profile,seg,rot=(0,0,0),loc=(0,0,0),phase=0.0):
        """Spins a profile of (radius, height, colour) points about z: each band takes its lower point's
        colour; a point at radius 0 closes the end to a single vertex."""
        rings=[]
        for r,z,_ in profile:
            if r<=1e-6: rings.append([s.bm.verts.new((0,0,z))])
            else: rings.append([s.bm.verts.new((r*math.cos(phase+2*math.pi*k/seg),r*math.sin(phase+2*math.pi*k/seg),z)) for k in range(seg)])
        faces=[]
        for i in range(len(rings)-1):
            a,b=rings[i],rings[i+1]; band=[]
            for k in range(seg):
                if len(a)==1: f=s.bm.faces.new((a[0],b[k],b[(k+1)%seg]))
                elif len(b)==1: f=s.bm.faces.new((a[k],a[(k+1)%seg],b[0]))
                else: f=s.bm.faces.new((a[k],a[(k+1)%seg],b[(k+1)%seg],b[k]))
                band.append(f)
            s.paint_faces(band,profile[i][2]); faces+=band
        vs=[v for r in rings for v in r]; s.place(vs,rot,loc); return vs
    def done(s,x):
        bmesh.ops.remove_doubles(s.bm,verts=s.bm.verts,dist=1e-5)
        bmesh.ops.recalc_face_normals(s.bm,faces=s.bm.faces)
        me=bpy.data.meshes.new(s.name); s.bm.to_mesh(me); s.bm.free()
        for p in me.polygons: p.use_smooth=False
        me.materials.append(mat); o=bpy.data.objects.new(s.name,me); sc.collection.objects.link(o); o.location.x=x
        return o

def egg_profile(h,color="egg",rings=7):
    """A hen's egg, broad end down: wider below its middle, a gentle point at the top."""
    R=h*0.38; out=[]
    for i in range(rings+1):
        t=math.pi*i/rings; z=h*(1-math.cos(t))/2
        r=R*math.sin(t)*(1.06-0.14*(z/h)) if 0<i<rings else 0
        out.append((r,z,color))
    return out

def heightfield(b,nx,ny,sx,sy,height,color,base=0.0):
    """A moulded sheet: a grid over sx × sy, raised by height(x, y), with a skirt down to its base."""
    g=[[b.bm.verts.new((-sx/2+sx*i/nx,-sy/2+sy*j/ny,height(-sx/2+sx*i/nx,-sy/2+sy*j/ny))) for j in range(ny+1)] for i in range(nx+1)]
    faces=[b.bm.faces.new((g[i][j],g[i+1][j],g[i+1][j+1],g[i][j+1])) for i in range(nx) for j in range(ny)]
    edge=[g[i][0] for i in range(nx+1)]+[g[nx][j] for j in range(1,ny+1)]+[g[i][ny] for i in range(nx-1,-1,-1)]+[g[0][j] for j in range(ny-1,0,-1)]
    low=[b.bm.verts.new((v.co.x,v.co.y,base)) for v in edge]
    for k in range(len(edge)):
        faces.append(b.bm.faces.new((edge[k],edge[(k+1)%len(edge)],low[(k+1)%len(edge)],low[k])))
    b.paint_faces(faces,color); return faces

def tray(name,color,x,plastic=False):
    """30 eggs, 6 × 5, in a moulded tray 30 cm square: pulp has round cups and cone posts between
    them; plastic has squarer cups, flat ribs and a rim."""
    t=B(name); P=0.05; nx,ny=6,5; cx0=-(nx-1)*P/2; cy0=-(ny-1)*P/2
    def h(x,y):
        u=(x-cx0)/P; v=(y-cy0)/P; fu=u-round(u); fv=v-round(v)
        inside=abs(x)<0.148 and abs(y)<0.123
        if not inside: return 0.034 if plastic else 0.022              # the rim
        if plastic:
            d=max(abs(fu),abs(fv))                                       # square cups
            cup=max(0.0,1-(d/0.42)**4)
            return 0.036-0.026*cup
        d=math.hypot(fu,fv); cup=max(0.0,1-(d/0.46)**2)                  # round cups
        post=max(0.0,1-math.hypot(abs(fu)-0.5,abs(fv)-0.5)/0.22)          # a cone where four cups meet
        return 0.03-0.024*cup+0.016*post
    heightfield(t,36,30,0.3,0.25,h,color)
    for i in range(nx):
        for j in range(ny):
            tone="egg" if random.random()>0.2 else "dust"                 # a few paler shells
            hh=random.uniform(0.054,0.06)
            t.lathe(egg_profile(hh,tone),10,rot=(random.uniform(-0.08,0.08),random.uniform(-0.08,0.08),0),
                    loc=(cx0+i*P+random.uniform(-0.002,0.002),cy0+j*P+random.uniform(-0.002,0.002),0.012),phase=random.random())
    return t.done(x)
tray("EggTray","shavings",-2.0)
tray("EggCrate","bag-green",-1.55,plastic=True)

# A 25 kg woven bag lying flat: about 85 × 50 cm, plump in the middle, pinched to its stitched ends
# (their corners poke out as ears), a fold sewn over at one end, two green bands, no brand.
bag=B("FeedBag")
vs=bmesh.ops.create_cube(bag.bm,size=1)["verts"]; bmesh.ops.scale(bag.bm,vec=(0.5,0.85,0.2),verts=vs)
bmesh.ops.subdivide_edges(bag.bm,edges=list(bag.bm.edges),cuts=7,use_grid_fill=True)
vs=list(bag.bm.verts)                                                    # the bag is all there is so far
for v in vs:
    ay=abs(v.co.y)/0.425; ax=abs(v.co.x)/0.25
    fy=max(0.0,1-ay**3); fx=max(0.0,1-ax**2.2)
    v.co.z*=0.12+0.88*(fx*fy)**0.45                                     # thick in the middle, flat at the seams
    v.co.x*=0.9+0.1*fy+0.06*(1-fy)*ax                                   # the ears at the stitched ends
    v.co.y*=0.96+0.04*fx
    if v.co.z>0: v.co.z+=random.uniform(-0.004,0.004)*fx*fy             # the weave's slack
    v.co.z+=0.09
bag.paint(vs,"cream")
band=[f for f in bag.bm.faces if f.normal.z>0.2 and (abs(f.calc_center_median().y-0.12)<0.07 or abs(f.calc_center_median().y+0.2)<0.025)]
bag.paint_faces(band,"bag-green")
bag.box((0.5,0.045,0.012),(0,0.405,0.098),"cream",rot=(0.35,0,0),bevel=0.004)   # the folded-over end
for sy in (1,-1): bag.box((0.47,0.012,0.008),(0,sy*0.418,0.093),"shavings")      # its stitching
bag.done(-0.95)

# A tube feeder: a pan with a lip that curls in, eight grill bars, feed heaped in it, a skirt that
# sets the gap, the tube, a domed lid and a wire hanger on a cord.
fd=B("Feeder")
fd.lathe([(0,0.004,"comb-red"),(0.19,0.0,"comb-red"),(0.222,0.012,"comb-red"),(0.236,0.05,"comb-red"),(0.232,0.072,"comb-red"),
          (0.214,0.074,"comb-red"),(0.2,0.058,"comb-red"),(0.198,0.03,"feed"),(0.12,0.046,"feed"),(0.0,0.052,"feed")],20)
for k in range(8):
    fd.box((0.012,0.19,0.012),(0,0.11,0.072),"comb-red",rot=(0,0,k*math.pi/4),bevel=0.003)
fd.lathe([(0.08,0.05,"comb-red"),(0.13,0.09,"comb-red"),(0.135,0.105,"comb-red"),(0.094,0.15,"comb-red"),(0.092,0.5,"comb-red"),
          (0.1,0.505,"comb-red"),(0.138,0.53,"comb-red"),(0.134,0.548,"comb-red"),(0.1,0.58,"comb-red"),(0.05,0.6,"comb-red"),(0,0.605,"comb-red")],16)
for k in range(10):                                                     # the wire hoop over the lid
    a0=math.pi*k/10; a1=math.pi*(k+1)/10
    p0=Vector((0.1*math.cos(a0),0,0.6+0.1*math.sin(a0))); p1=Vector((0.1*math.cos(a1),0,0.6+0.1*math.sin(a1))); m=(p0+p1)/2
    fd.box(((p1-p0).length,0.006,0.006),m,"mesh",rot=(0,-math.atan2(p1.z-p0.z,p1.x-p0.x),0))
fd.lathe([(0.003,0.7,"mesh"),(0.003,1.05,"mesh")],4)                     # the cord
fd.done(-0.25)

# A bell drinker: the trough with its rolled rim and water, the bell over it, the ballast cap and
# valve on top, the hook and its cord.
dr=B("Drinker")
dr.lathe([(0,0.004,"comb-red"),(0.2,0.0,"comb-red"),(0.218,0.012,"comb-red"),(0.222,0.042,"comb-red"),(0.212,0.05,"comb-red"),
          (0.2,0.04,"teal-light"),(0.168,0.036,"comb-red"),(0.172,0.06,"comb-red"),(0.14,0.12,"comb-red"),(0.085,0.2,"comb-red"),
          (0.055,0.26,"comb-red"),(0.05,0.275,"charcoal-mid"),(0.052,0.3,"charcoal-mid"),(0.03,0.315,"charcoal-mid"),(0.016,0.32,"mesh"),
          (0.016,0.37,"mesh"),(0,0.372,"mesh")],20)
for k in range(8):                                                       # the hook
    a0=math.pi*k/8*1.6-0.3; a1=math.pi*(k+1)/8*1.6-0.3
    p0=Vector((0.025*math.cos(a0),0,0.4+0.025*math.sin(a0))); p1=Vector((0.025*math.cos(a1),0,0.4+0.025*math.sin(a1))); m=(p0+p1)/2
    dr.box(((p1-p0).length,0.005,0.005),m,"mesh",rot=(0,-math.atan2(p1.z-p0.z,p1.x-p0.x),0))
dr.lathe([(0.003,0.42,"mesh"),(0.003,0.95,"mesh")],4)
dr.done(0.35)

# A generic single-cab pickup, about 5 × 1.8 m, teal, no badges or logos. The body is its side
# profile (wheel arches cut in, the bonnet's slope, the nose) pushed across and bevelled; the cab
# narrows to its roof; glass sits proud of the panels; tyres and rims are lathed.
pk=B("Pickup")
def side(points,width,color,bevel):
    """A part cut from its side profile (x, z), pushed across ±width/2 and bevelled."""
    left=[pk.bm.verts.new((x,-width/2,z)) for x,z in points]
    face=pk.bm.faces.new(left)
    ext=bmesh.ops.extrude_face_region(pk.bm,geom=[face])
    top=[g for g in ext["geom"] if isinstance(g,bmesh.types.BMVert)]
    bmesh.ops.translate(pk.bm,vec=(0,width,0),verts=top)
    vs=pk._linked(left)
    bmesh.ops.recalc_face_normals(pk.bm,faces=list({f for v in vs for f in v.link_faces}))
    vs=pk._bevel(vs,bevel)
    pk.paint(vs,color); return vs
def arch(cx,R=0.47,zc=0.42,zb=0.48,n=8):
    a0=math.asin((zb-zc)/R)
    return [(cx-R*math.cos(a0+(math.pi-2*a0)*k/n),zc+R*math.sin(a0+(math.pi-2*a0)*k/n)) for k in range(n+1)]
FRONT,REAR=1.6,-1.5
body=[(-2.5,0.5)]+arch(REAR)+arch(FRONT)+[(2.42,0.5),(2.52,0.62),(2.5,0.98),(1.5,1.06),(-2.5,1.04)]
side(body,1.76,"brand-teal",0.035)
cab=side([(-0.18,1.0),(1.5,1.0),(1.02,1.6),(-0.12,1.62)],1.7,"brand-teal",0.05)
for v in cab:                                                            # the roof narrower than the doors
    if v.co.z>1.3: v.co.y*=1-0.1*(v.co.z-1.3)/0.32
def glass(corners):
    vs=[pk.bm.verts.new(c) for c in corners]; f=pk.bm.faces.new(vs); pk.paint_faces([f],"charcoal-mid")
glass([(1.46,-0.72,1.08),(1.46,0.72,1.08),(1.085,0.66,1.55),(1.085,-0.66,1.55)])        # windscreen, on the slope
glass([(-0.205,0.68,1.12),(-0.205,-0.68,1.12),(-0.16,-0.62,1.55),(-0.16,0.62,1.55)])     # rear window
for sy in (1,-1):
    y0=sy*0.856; y1=sy*0.79
    pts=[(0.0,y0,1.1),(1.3,y0,1.1),(0.98,y1,1.53),(0.02,y1,1.55)]
    glass(pts if sy>0 else pts[::-1])
    pk.box((0.01,0.012,0.5),(0.32,sy*0.885,0.78),"charcoal-mid")      # the door's seam
    pk.box((0.14,0.03,0.03),(0.12,sy*0.89,0.92),"zinc-shade",bevel=0.006)   # its handle
    pk.box((0.1,0.16,0.1),(1.25,sy*0.95,1.22),"charcoal",bevel=0.015)  # the mirror
pk.box((1.0,1.62,0.04),(-1.6,0,1.05),"charcoal-mid")                    # the bed's floor
for sy in (1,-1): pk.box((2.25,0.07,0.36),(-1.38,sy*0.845,1.22),"brand-teal",bevel=0.02)
pk.box((2.25,1.62,0.04),(-1.38,0,1.05),"charcoal-mid")
pk.box((0.07,1.76,0.36),(-2.47,0,1.22),"brand-teal",bevel=0.02)        # the tailgate
pk.box((0.05,1.6,0.3),(2.51,0,0.8),"charcoal",bevel=0.01)              # the grille, plain
for k in range(3): pk.box((0.02,1.5,0.025),(2.54,0,0.7+0.1*k),"zinc-shade")
for sy in (1,-1):
    pk.box((0.06,0.3,0.13),(2.5,sy*0.66,0.9),"lamp",bevel=0.015)        # headlamps
    pk.box((0.05,0.14,0.22),(-2.51,sy*0.72,0.86),"comb-red",bevel=0.01) # tail lamps
pk.box((0.16,1.84,0.14),(2.54,0,0.52),"zinc-shade",bevel=0.03)          # bumpers
pk.box((0.14,1.84,0.13),(-2.53,0,0.52),"zinc-shade",bevel=0.03)
tyre=[(0.19,-0.12,"charcoal"),(0.33,-0.13,"charcoal"),(0.375,-0.105,"charcoal"),(0.39,-0.04,"charcoal"),(0.39,0.04,"charcoal"),
      (0.375,0.105,"charcoal"),(0.33,0.13,"charcoal"),(0.2,0.12,"zinc"),(0.17,0.1,"zinc"),(0.07,0.085,"zinc-shade"),(0.0,0.095,"zinc-shade")]
for cx in (FRONT,REAR):
    for sy in (1,-1):
        rot=(-math.pi/2,0,0) if sy>0 else (math.pi/2,0,0)                # the rim faces out on both sides
        pk.lathe(tyre,16,rot=rot,loc=(cx,sy*0.76,0.39))
pk.done(3.5)
print("props", [(o.name, sum(len(p.vertices)-2 for p in o.data.polygons)) for o in sc.objects if o.type=="MESH"])
