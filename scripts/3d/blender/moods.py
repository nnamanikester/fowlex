# Camera, sun, sky and lamps for the 9.7 mood frames, after farm-blockout.py. Set MOOD to "dawn",
# "noon", "golden" or "night", then exec() this file in Blender and render (EEVEE, Standard view).
import bpy, math
from mathutils import Vector
sc=bpy.context.scene
def hexc(h,a=1):
    h=h.lstrip("#"); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return tuple((x/12.92 if x<=0.04045 else ((x+0.055)/1.055)**2.4) for x in c)+(a,)
cam=bpy.data.objects.get("FarmCam")
if not cam:
    cam=bpy.data.objects.new("FarmCam",bpy.data.cameras.new("FarmCam")); sc.collection.objects.link(cam)
if cam.name not in sc.objects: sc.collection.objects.link(cam)
cam.data.lens=32
cam.location=(36,-30,10)
d=Vector((-2,7,1.5))-cam.location; cam.rotation_euler=d.to_track_quat('-Z','Y').to_euler()
sc.camera=cam
sun=bpy.data.objects.get("FarmSun")
if not sun:
    sun=bpy.data.objects.new("FarmSun",bpy.data.lights.new("FarmSun","SUN")); sc.collection.objects.link(sun)
if sun.name not in sc.objects: sc.collection.objects.link(sun)
w=sc.world or bpy.data.worlds.new("FarmWorld"); sc.world=w; w.use_nodes=True
bg=next(n for n in w.node_tree.nodes if n.type=="BACKGROUND")
for o in [o for o in sc.objects if o.name.startswith("Lamp")]: bpy.data.objects.remove(o)
M={
 "dawn":  dict(elev=9,  az=-60, sun="#f2b38a", e=2.0, sky="#c3d7df", s=0.45),
 "noon":  dict(elev=72, az=-30, sun="#fff6e8", e=2.6, sky="#9cc7de", s=0.55),
 "golden":dict(elev=11, az=120, sun="#f0a052", e=2.8, sky="#e3a877", s=0.45),
 "night": dict(elev=35, az=60,  sun="#9cb8d8", e=0.25, sky="#0e212a", s=0.12),
}[MOOD]
sun.data.energy=M["e"]; sun.data.color=hexc(M["sun"])[:3]; sun.data.angle=math.radians(3)
sun.rotation_euler=(math.radians(90-M["elev"]),0,math.radians(M["az"]))
# The camera sees the sky's own colour; the scene is lit by it at strength s.
wn=w.node_tree.nodes; wl=w.node_tree.links
lp=wn.get("LP") or wn.new("ShaderNodeLightPath"); lp.name="LP"
cam_bg=wn.get("CamBG") or wn.new("ShaderNodeBackground"); cam_bg.name="CamBG"
mix=wn.get("Mix") or wn.new("ShaderNodeMixShader"); mix.name="Mix"
out=next(n for n in wn if n.type=="OUTPUT_WORLD")
wl.new(lp.outputs["Is Camera Ray"],mix.inputs[0]); wl.new(bg.outputs[0],mix.inputs[1]); wl.new(cam_bg.outputs[0],mix.inputs[2]); wl.new(mix.outputs[0],out.inputs["Surface"])
bg.inputs[0].default_value=hexc(M["sky"]); bg.inputs[1].default_value=M["s"]
cam_bg.inputs[0].default_value=hexc(M["sky"]); cam_bg.inputs[1].default_value=1.0
if MOOD=="night":
    for (x,y) in [(-12,0),(0,0),(12,0),(-12,14),(0,14),(12,14),(-14,-13),(-14,19.5)]:
        L=bpy.data.objects.new("Lamp",bpy.data.lights.new("Lamp","POINT")); sc.collection.objects.link(L)
        L.location=(x,y,2.3); L.data.energy=180; L.data.color=hexc("#ffd27a")[:3]; L.data.shadow_soft_size=0.3
try: sc.view_settings.view_transform="Standard"
except TypeError as e: print(e)
sc.render.resolution_x=1600; sc.render.resolution_y=1000
try: sc.render.engine="BLENDER_EEVEE"
except TypeError as e: print(e)
print("mood",MOOD)
