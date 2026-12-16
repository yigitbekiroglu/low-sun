"""Build the player's Hyundai i20 N from the user's model and write car/coupe.glb.

Run from the repository root:
    /Applications/Blender.app/Contents/MacOS/Blender -b --python atelier/voiture/i20n.py
Add `-- --preview out.png` to also render check images.

Sources (override with the I20N_PARTS and I20N_PRINT environment variables):
  - the 28 OBJ parts the 3D-print project was made from: panels, trim, lamps, rims, interior
  - the print project's .blend: its one-piece body has closed windows, used here as the glass

The car is scaled so its wheelbase matches the game's hub positions
(Blender axes: X across, -Y forward, Z up; hubs at y -1.40 and 1.38).
"""
import bpy, bmesh, os, sys
import numpy as np
from math import radians
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'car' / 'coupe.glb'
PARTS = Path(os.environ.get('I20N_PARTS', Path.home() / 'Downloads' / 'Hyundai i20 N 2021'))
PRINT = Path(os.environ.get('I20N_PRINT', Path.home() / '.gemini/antigravity/scratch/hyundai-i20-n-3dprint/Hyundai_i20_N_2021_1_24.blend'))

# Source units: wheel hubs of the OBJ parts.
HUB_FRONT, HUB_REAR, HUB_Z, HUB_X = -50.7839, 50.9292, 12.2419, 31.0
K = 2.78 / (HUB_REAR - HUB_FRONT)            # metres per source unit
# The print file is the same car, scaled and shifted.
PRINT_SCALE, PRINT_SHIFT_Y = 1.06411, 2.71

# part number -> (output object, material, triangle budget)
PLAN = {
    0: ('body_shell', 'paint', 34000), 1: ('body_shell', 'paint', 30000),
    6: ('interior_cabin', 'interior_dark', 14000),
    7: ('trim_black', 'black', 8000), 8: ('trim_black', 'black', 12000), 10: ('trim_black', 'black', 18000),
    11: ('trim_black', 'black', 10000), 15: ('trim_black', 'black', 0), 16: ('trim_black', 'black', 6000),
    9: ('trim_under', 'under', 6000),
    12: ('trim_plates', 'dial', 0), 13: ('trim_chrome', 'chrome', 9000), 24: ('trim_chrome', 'chrome', 0),
    14: ('lamps_red', 'lens_red', 3000), 22: ('lamps_red', 'lens_red', 1500), 23: ('lamps_red', 'lens_red', 0),
    25: ('lamps_red', 'lens_red', 0),
    17: ('accents_red', 'lens_red', 5000), 21: ('accents_red', 'lens_red', 2500),
    18: ('lamps_front', 'reflector', 0),
}
RIMS = {5: 'FL', 3: 'FR', 4: 'RL', 2: 'RR'}
RIM_TRIS, TYRE_TRIS, DISC_TRIS, GLASS_TRIS = 11000, 2400, 500, 9000
# Registration plates, in source units: centre, across, up, outward, width, height.
PLATE_TEXT = '52 ABN 205'
PLATES = [
    ((0, -81.616, 16.87), (1, 0, 0), (0, 0, 1), (0, -1, 0), 22.1, 4.77),
    ((0, 75.567, 19.32), (-1, 0, 0), (0, -0.289, 0.957), (0, 0.957, 0.289), 21.65, 4.84),
]
# Small parts of these that sit on a wheel turn with it (centre caps, nuts).
ON_WHEEL = (11, 13)


def mat(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def activate(ob):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def weld(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(ob.data)
    bm.free()


def simplify(ob, budget):
    me = ob.data
    me.calc_loop_triangles()
    tris = len(me.loop_triangles)
    if budget and tris > budget:
        mod = ob.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = budget / tris
        activate(ob)
        bpy.ops.object.modifier_apply(modifier=mod.name)


def paint_with(ob, material):
    ob.data.materials.clear()
    ob.data.materials.append(mat(material))


def keep_faces(ob, keep):
    """Copy of ob holding only the faces for which keep(centre) is true."""
    piece = ob.copy()
    piece.data = ob.data.copy()
    bpy.context.scene.collection.objects.link(piece)
    bm = bmesh.new()
    bm.from_mesh(piece.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.calc_center_median())], context='FACES')
    bm.to_mesh(piece.data)
    bm.free()
    return piece


def wheel_of(c):
    return ('F' if c.y < 0 else 'R') + ('L' if c.x > 0 else 'R')


def near_wheel(ob):
    """Wheel key when ob is a small part sitting on a hub, else None."""
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    if not len(co):
        return None
    c = co.mean(0)
    for hub in (HUB_FRONT, HUB_REAR):
        if np.hypot(c[1] - hub, c[2] - HUB_Z) < 10.5 and abs(c[0]) > 27 and np.ptp(co[:, 1]) < 16:
            return wheel_of(Vector(c))
    return None


def load_parts():
    parts = {}
    for i in set(PLAN) | set(RIMS) | {19, 20}:
        bpy.ops.wm.obj_import(filepath=str(PARTS / f'model_{i}.obj'), forward_axis='Y', up_axis='Z')
        ob = bpy.context.selected_objects[0]
        ob.name = f'model_{i}'
        weld(ob)
        parts[i] = ob
    return parts


def glass_from_print():
    """Upper skin of the one-piece print body, pulled just inside the panels."""
    with bpy.data.libraries.load(str(PRINT)) as (src, dst):
        dst.objects = [n for n in src.objects if n == 'Hyundai_i20_N_Body']
    ob = dst.objects[0]
    bpy.context.scene.collection.objects.link(ob)
    ob.matrix_world.identity()
    me = ob.data
    n = len(me.vertices)
    co = np.empty(n * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    co[:, 1] -= PRINT_SHIFT_Y
    co /= PRINT_SCALE
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    bm = bmesh.new()
    bm.from_mesh(me)
    drop = []
    for f in bm.faces:
        c = f.calc_center_median()
        outward = f.normal.dot(Vector((c.x, (c.y - 5) * 0.5, c.z - 25)))
        if c.z < 34 or outward <= 0:
            drop.append(f)
    bmesh.ops.delete(bm, geom=drop, context='FACES')
    bm.normal_update()
    for v in bm.verts:
        v.co -= 0.45 * v.normal
    bm.to_mesh(me)
    bm.free()
    ob.name = me.name = 'body_glass'
    paint_with(ob, 'glass')
    simplify(ob, GLASS_TRIS)
    return ob


def lettering(text):
    """Flat mesh of the text: vertices centred on the origin, and faces."""
    curve = bpy.data.curves.new('text', 'FONT')
    curve.body = text
    ob = bpy.data.objects.new('text', curve)
    bpy.context.scene.collection.objects.link(ob)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    pts = np.array([v.co[:2] for v in me.vertices])
    pts -= (pts.min(0) + pts.max(0)) / 2
    faces = [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return pts, faces


def plate_marks():
    """Blue country band, TR and the number, laid just over each plate."""
    bm = bmesh.new()

    def add(pts, faces, frame, lift, width, height, at, slot):
        c, u, v, n = (Vector(a) for a in frame)
        k = min(width / np.ptp(pts[:, 0]), height / np.ptp(pts[:, 1]))
        verts = [bm.verts.new(c + u * (at[0] + x * k) + v * (at[1] + y * k) + n * lift) for x, y in pts]
        for f in faces:
            bm.faces.new([verts[i] for i in f]).material_index = slot

    square = (np.array([(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)]), [(0, 1, 2, 3)])
    number, country = lettering(PLATE_TEXT), lettering('TR')
    plate = bpy.data.objects['model_12'].data
    for c, u, v, n, w, h in PLATES:
        # Sit on the plate's outermost point: the rear one is slightly bowed.
        out = max(p.co.dot(Vector(n)) for p in plate.vertices if p.co.y * c[1] > 0)
        c = Vector(c) + Vector(n) * (out - Vector(c).dot(Vector(n)))
        frame, band = (c, u, v, n), 0.085 * w
        pts = square[0] * np.array([band, h * 0.94])
        add(pts, square[1], frame, 0.05, band, h, (-w / 2 + band / 2 + 0.01 * w, 0), 1)
        add(*country, frame, 0.09, band * 0.62, h * 0.2, (-w / 2 + band / 2 + 0.01 * w, -h * 0.27), 2)
        add(*number, frame, 0.07, w * 0.80, h * 0.62, (band / 2 + 0.01 * w, 0), 0)
    return new_object('plate_marks', bm, ['black', 'paint', 'dial'])


def new_object(name, bm, materials):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in materials:
        me.materials.append(mat(m))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def join(obs, name):
    obs = [o for o in obs if len(o.data.polygons)]
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = name
    return ob


def to_game(ob, pivot=None):
    """Source units to metres, hubs on the game's axle lines, optional wheel pivot as origin."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    co[:, 1] -= HUB_FRONT
    co *= K
    co[:, 1] -= 1.40
    if pivot is not None:
        co -= np.array(pivot)
        ob.location = pivot
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    for poly in me.polygons:
        poly.use_smooth = True
    me.set_sharp_from_angle(angle=radians(42))


def shade(ob, value):
    """Flat occlusion value in the colour channel the loader reads."""
    layer = ob.data.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    vals = np.tile(np.array([value, value, value, 1.0]), len(layer.data))
    layer.data.foreach_set('color', vals)


OCCLUSION = {'interior_cabin': 0.62, 'trim_under': 0.45}


def build():
    parts = load_parts()
    groups, wheels = {}, {k: [] for k in ('FL', 'FR', 'RL', 'RR')}

    for i, key in RIMS.items():
        simplify(parts[i], RIM_TRIS)
        paint_with(parts[i], 'wheel_metal')
        wheels[key].append(parts[i])
    for i, material, budget in ((20, 'rubber', TYRE_TRIS), (19, 'brake', DISC_TRIS)):
        paint_with(parts[i], material)
        for key in wheels:
            piece = keep_faces(parts[i], lambda c, key=key: wheel_of(c) == key)
            simplify(piece, budget)
            wheels[key].append(piece)
        bpy.data.objects.remove(parts[i])

    for i, (name, material, budget) in PLAN.items():
        ob = parts[i]
        paint_with(ob, material)
        if i in ON_WHEEL:
            activate(ob)
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.mesh.separate(type='LOOSE')
            bpy.ops.object.mode_set(mode='OBJECT')
            fixed = []
            for piece in bpy.context.selected_objects:
                key = near_wheel(piece)
                (wheels[key] if key else fixed).append(piece)
            ob = join(fixed, f'model_{i}')
        simplify(ob, budget)
        groups.setdefault(name, []).append(ob)

    made = [glass_from_print(), plate_marks()]
    for name, obs in groups.items():
        made.append(join(obs, name))
    for ob in made:
        to_game(ob)
        shade(ob, OCCLUSION.get(ob.name, 1.0))
    for key, obs in wheels.items():
        ob = join(obs, 'wheel_' + key)
        side = 1 if key[1] == 'L' else -1
        hub = HUB_FRONT if key[0] == 'F' else HUB_REAR
        to_game(ob, pivot=(side * HUB_X * K, (hub - HUB_FRONT) * K - 1.40, HUB_Z * K))
        shade(ob, 1.0)
        made.append(ob)
    return made


def preview(path):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    scene.display.shading.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = 1100, 700
    colours = {'paint': (0.33, 0.55, 0.85), 'glass': (0.03, 0.04, 0.05), 'chrome': (0.8, 0.8, 0.82), 'black': (0.02, 0.02, 0.02),
               'under': (0.05, 0.05, 0.05), 'rubber': (0.03, 0.03, 0.03), 'interior_dark': (0.1, 0.09, 0.08),
               'lens_red': (0.7, 0.02, 0.02), 'reflector': (0.9, 0.9, 0.85), 'wheel_metal': (0.12, 0.12, 0.13), 'brake': (0.4, 0.4, 0.4)}
    for m in bpy.data.materials:
        m.diffuse_color = (*colours.get(m.name.split('.')[0], (0.4, 0.4, 0.4)), 1)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.lens = 60
    for tag, pos in (('rear', (0.6, 5.0, 0.9)), ('front', (-0.6, -5.0, 0.8)), ('side', (8.0, 0.0, 1.2))):
        cam.location = pos
        cam.rotation_euler = (Vector((0, 0, 0.6)) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(Path(path).with_name(Path(path).stem + '_' + tag + '.png'))
        bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    made = build()
    for ob in list(bpy.data.objects):
        if ob not in made:
            bpy.data.objects.remove(ob)
    total = 0
    for ob in made:
        ob.data.calc_loop_triangles()
        total += len(ob.data.loop_triangles)
        print('I20N', ob.name, len(ob.data.loop_triangles), [round(v, 2) for v in ob.location])
    print('I20N total triangles', total)
    bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', export_yup=True, export_apply=True,
                              export_texcoords=False, export_normals=True, export_materials='EXPORT',
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_animations=False, export_cameras=False, export_lights=False)
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if '--preview' in args:
        preview(args[args.index('--preview') + 1])


main()
