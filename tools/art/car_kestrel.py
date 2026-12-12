"""
Modelo original del Kestrel: cupé ligero de drift. Se genera entero por código.

Uso:  python3 tools/art/car_kestrel.py [--preview DIR]
Salida: public/assets/kestrel.glb  y  public/assets/kestrel_paint.png / kestrel_paint_n.png

Ejes (Blender): X = morro, Y = izquierda, Z = arriba. Origen: centro de gravedad en el suelo.
"""
import math
import os
import sys

import bpy  # debe ir antes que bmesh y mathutils
import bmesh
import cairocffi as cairo
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "public", "assets")
TEX = "/tmp/kestrel"  # texturas intermedias (van incrustadas en el .glb)

AXLE_F, AXLE_R = 1.15, -1.30
WHEEL_R = 0.325
ARCH_R = 0.39
X_TAIL, X_NOSE = -2.12, 2.04
TRACK_Y = 0.868
UV_X0, UV_X1, UV_W = -2.16, 2.08, 2.2  # ventana de la textura cenital


# ---------------------------------------------------------------- curvas
def pchip(points):
    """Interpolación cúbica monótona (Fritsch-Carlson) sobre [(x, y), ...]."""
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    n = len(xs)
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])

    def f(x):
        x = min(max(x, xs[0]), xs[-1])
        i = 0
        while i < n - 2 and x > xs[i + 1]:
            i += 1
        t = (x - xs[i]) / h[i]
        t2, t3 = t * t, t * t * t
        return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i]
                + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1])

    return f


# Planta: morro afilado, aletas delanteras marcadas, cintura estrecha y caderas anchas.
half_width = pchip([(-2.12, .70), (-2.07, .80), (-1.90, .875), (-1.55, .935), (-1.30, .945), (-0.95, .915),
                    (-0.55, .835), (-0.10, .805), (0.35, .800), (0.70, .820), (0.95, .860), (1.20, .872),
                    (1.45, .845), (1.70, .800), (1.87, .725), (1.98, .625), (2.04, .50)])
center_z = pchip([(-2.12, .80), (-2.03, .885), (-1.80, .865), (-1.45, .85), (-1.0, .83), (-0.5, .80),
                  (0.3, .80), (0.75, .795), (1.05, .745), (1.45, .675), (1.75, .60), (1.93, .51), (2.04, .40)])
fender_z = pchip([(-2.12, .80), (-1.95, .885), (-1.65, .925), (-1.30, .945), (-0.95, .895), (-0.55, .815),
                  (0.2, .785), (0.70, .795), (0.95, .815), (1.18, .825), (1.45, .760), (1.72, .655),
                  (1.92, .53), (2.04, .40)])
shoulder_z = pchip([(-2.12, .72), (-1.9, .77), (-1.30, .785), (-0.7, .70), (0.2, .66), (0.8, .68),
                    (1.15, .725), (1.5, .65), (1.8, .53), (2.04, .36)])
bottom_z = pchip([(-2.12, .42), (-2.0, .30), (-1.75, .19), (1.6, .16), (1.9, .17), (2.04, .22)])


def top_profile(x):
    zc, zf, zs = center_z(x), fender_z(x), shoulder_z(x)
    valley = 0.030 if x > 0.75 else 0.012
    return pchip([(0.0, zc), (0.30, zc - .004), (0.55, min(zc, zf) - valley), (0.78, zf),
                  (0.91, zf - .028), (1.0, zs)])


def surf(x, y):
    """Altura de la superficie superior de la carrocería en (x, y)."""
    w = half_width(x)
    return top_profile(x)(min(abs(y) / w, 1.0))


def arch_z(x):
    for ax in (AXLE_F, AXLE_R):
        dx = abs(x - ax)
        if dx < ARCH_R:
            return WHEEL_R + math.sqrt(ARCH_R * ARCH_R - dx * dx)
    return 0.0


def samples(a, b, step, extra=()):
    n = max(2, int(math.ceil((b - a) / step)) + 1)
    vals = sorted(set([round(a + (b - a) * i / (n - 1), 5) for i in range(n)] + [round(e, 5) for e in extra]))
    out = [vals[0]]
    for v in vals[1:]:
        if v - out[-1] > 0.004:
            out.append(v)
    return out


# ---------------------------------------------------------------- materiales y mallas
MATS = {}


def mat(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0, alpha=1.0, coat=0.0, tex=None, ntex=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.04
    b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    if tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(tex)
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    if ntex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(ntex)
        t.image.colorspace_settings.name = "Non-Color"
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    MATS[name] = m
    return m


class Mesh:
    def __init__(self):
        self.v, self.f, self.fm, self.uv = [], [], [], []

    def vert(self, p):
        self.v.append(tuple(p))
        return len(self.v) - 1

    def face(self, idx, material):
        self.f.append(tuple(idx))
        self.fm.append(material)

    def grid(self, rows, material_fn, flip=False):
        """rows: lista de listas de puntos. material_fn(i, j) -> nombre o None."""
        ids = [[self.vert(p) for p in r] for r in rows]
        for i in range(len(rows) - 1):
            for j in range(len(rows[i]) - 1):
                m = material_fn(i, j)
                if m is None:
                    continue
                q = [ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j + 1]]
                self.face(q[::-1] if flip else q, m)

    def build(self, name, smooth=True, origin=(0, 0, 0), sharp_deg=38):
        me = bpy.data.meshes.new(name)
        o = Vector(origin)
        me.from_pydata([Vector(p) - o for p in self.v], [], self.f)
        names = sorted(set(self.fm))
        for n in names:
            me.materials.append(MATS[n])
        uvl = me.uv_layers.new(name="UVMap")
        for pi, poly in enumerate(me.polygons):
            poly.material_index = names.index(self.fm[pi])
            poly.use_smooth = smooth
            for li in poly.loop_indices:
                co = me.vertices[me.loops[li].vertex_index].co + o
                uvl.data[li].uv = ((co.x - UV_X0) / (UV_X1 - UV_X0), (co.y + UV_W / 2) / UV_W)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0006)
        lim = math.radians(sharp_deg)
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > lim:
                e.smooth = False
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(name, me)
        ob.location = o
        bpy.context.collection.objects.link(ob)
        return ob


def box(mesh, center, size, material, rot=None):
    cx, cy, cz = center
    sx, sy, sz = (s / 2 for s in size)
    pts = [Vector((dx * sx, dy * sy, dz * sz)) for dx in (-1, 1) for dy in (-1, 1) for dz in (-1, 1)]
    if rot:
        pts = [rot @ p for p in pts]
    ids = [mesh.vert(p + Vector((cx, cy, cz))) for p in pts]
    for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
        mesh.face([ids[i] for i in q], material)


def tube(mesh, path, radius, material, seg=10):
    rows = []
    for i, p in enumerate(path):
        a = Vector(path[max(0, i - 1)])
        b = Vector(path[min(len(path) - 1, i + 1)])
        t = (b - a).normalized()
        u = t.orthogonal().normalized()
        w = t.cross(u)
        rows.append([Vector(p) + (u * math.cos(k / seg * math.tau) + w * math.sin(k / seg * math.tau)) * radius
                     for k in range(seg + 1)])
    mesh.grid(rows, lambda i, j: material, flip=True)


def decal(mesh, corners, material, offset=0.008, n=12, m=8, z_fn=surf):
    """Parche que se amolda a la carrocería. corners = 4 puntos (x, y) en orden."""
    c = [Vector((x, y, 0)) for x, y in corners]
    rows = []
    for i in range(n + 1):
        t = i / n
        a = c[0].lerp(c[1], t)
        b = c[3].lerp(c[2], t)
        row = []
        for j in range(m + 1):
            p = a.lerp(b, j / m)
            row.append((p.x, p.y, z_fn(p.x, p.y) + offset))
        rows.append(row)
    area = 0
    for k in range(4):
        x1, y1 = corners[k]
        x2, y2 = corners[(k + 1) % 4]
        area += x1 * y2 - x2 * y1
    mesh.grid(rows, lambda i, j: material, flip=area < 0)


def mirrored(corners):
    return [(x, -y) for x, y in corners]


# ---------------------------------------------------------------- carrocería
CAB_X0, CAB_X1 = -1.25, 0.80
cab_h = pchip([(-1.25, .875), (-0.98, 1.075), (-0.70, 1.195), (-0.35, 1.235), (0.05, 1.205), (0.42, 1.03), (0.80, .805)])
cab_base_w = pchip([(-1.25, .56), (-0.85, .66), (-0.3, .70), (0.35, .69), (0.80, .63)])
cab_roof_w = pchip([(-1.25, .42), (-0.70, .50), (-0.2, .535), (0.1, .53), (0.80, .57)])
CAB_BASE_Z = 0.74


def body(mesh):
    xs = samples(X_TAIL, X_NOSE, 0.035, extra=[AXLE_F - ARCH_R, AXLE_F + ARCH_R, AXLE_R - ARCH_R, AXLE_R + ARCH_R])
    ss = samples(0.0, 1.0, 0.045, extra=[0.55, 0.78, 0.91])
    for side in (1, -1):
        rows = []
        for x in xs:
            w, prof = half_width(x), top_profile(x)
            rows.append([(x, side * s * w, prof(s)) for s in ss])

        def top_mat(i, j):
            x = (xs[i] + xs[i + 1]) / 2
            y = (ss[j] + ss[j + 1]) / 2 * half_width(x)
            if CAB_X0 + 0.06 < x < CAB_X1 - 0.08 and y < cab_base_w(x) - 0.14:
                return None  # hueco del habitáculo
            return "paint"

        mesh.grid(rows, top_mat, flip=side < 0)
        # Costado: del hombro a los bajos, recortado por los pasos de rueda.
        srows = []
        for x in xs:
            w, zs = half_width(x), shoulder_z(x)
            zb = max(bottom_z(x), arch_z(x))
            zb = min(zb, zs - 0.012)
            pts = [(0.0, zs), (0.010, zs - (zs - zb) * 0.22), (0.004, zs - (zs - zb) * 0.5),
                   (-0.020, zs - (zs - zb) * 0.82), (-0.050, zb)]
            srows.append([(x, side * (w + dw), z) for dw, z in pts])
        mesh.grid(srows, lambda i, j: "carbon" if j == 3 and arch_z((xs[i] + xs[i + 1]) / 2) == 0 else "paint", flip=side < 0)
        # Borde negro del paso de rueda.
        for ax in (AXLE_F, AXLE_R):
            path = []
            for k in range(17):
                a = math.pi * k / 16
                x = ax + math.cos(a) * ARCH_R
                z = min(WHEEL_R + math.sin(a) * ARCH_R, shoulder_z(x) - 0.012)
                path.append((x, side * (half_width(x) - 0.035), max(z, bottom_z(x))))
            tube(mesh, path, 0.020, "trim", seg=6)
    # Tapas de morro y cola
    for x, flip in ((X_NOSE, False), (X_TAIL, True)):
        w, prof = half_width(x), top_profile(x)
        ring = [(x, s * w, prof(s)) for s in (0, .3, .55, .78, .91, 1.0)] + [(x, w - 0.02, bottom_z(x))]
        ring = ring + [(x, -px_y, pz) for (_, px_y, pz) in reversed(ring[1:])]
        ids = [mesh.vert(p) for p in ring]
        c = mesh.vert((x, 0, (center_z(x) + bottom_z(x)) / 2))
        for i in range(len(ids)):
            a, b = ids[i], ids[(i + 1) % len(ids)]
            mat_name = "paint" if not flip else "trim"
            mesh.face([c, a, b] if flip else [c, b, a], mat_name)
    # Fondo plano y forros de los pasos de rueda
    box(mesh, (-0.05, 0, 0.19), (3.6, 1.10, 0.05), "trim")
    for ax in (AXLE_F, AXLE_R):
        for side in (1, -1):
            box(mesh, (ax, side * 0.55, 0.45), (0.74, 0.05, 0.42), "trim")


def cabin(mesh):
    xs = samples(CAB_X0, CAB_X1, 0.035, extra=[-1.22, -1.17, -0.98, -0.70, -0.655, -0.36, -0.30, 0.055, 0.10, 0.56, 0.74])
    rs = samples(0, 1, 0.05, extra=[0.45, 0.60, 0.635, 0.69, 0.72, 0.95])

    def section(x, r):
        h, wr, wb = cab_h(x), cab_roof_w(x), cab_base_w(x)
        zb = min(CAB_BASE_Z, h - 0.01)
        edge = max(h - 0.062, zb)
        ys = pchip([(0, 0), (0.45, wr * 0.66), (0.62, wr), (0.70, wr + 0.028), (1.0, wb)])
        zs = pchip([(0, h), (0.45, h - 0.014), (0.62, edge), (0.70, max(edge - 0.030, zb)), (1.0, zb)])
        return ys(r), zs(r)

    for side in (1, -1):
        rows = []
        for x in xs:
            rows.append([(x, side * section(x, r)[0], section(x, r)[1]) for r in rs])

        def cab_mat(i, j):
            x = (xs[i] + xs[i + 1]) / 2
            r = (rs[j] + rs[j + 1]) / 2
            if r < 0.60:
                if 0.10 < x < 0.74:
                    return "glass"
                if 0.055 < x <= 0.10 or x >= 0.74:
                    return "trim"
                if -0.655 < x <= 0.055:
                    return "paint"
                if -0.70 < x <= -0.655:
                    return "trim"
                if -1.17 < x <= -0.70:
                    return "glass"
                return "paint"
            if r < 0.635:
                return "trim" if (x > 0.055 or x < -0.655) else "paint"
            if r < 0.69:
                return "paint"
            if -0.98 < x < 0.56:
                if -0.36 < x < -0.30 or r < 0.72 or r > 0.95:
                    return "trim"
                return "glass"
            return "paint"

        mesh.grid(rows, cab_mat, flip=side < 0)


def interior(mesh):
    box(mesh, (-0.22, 0, 0.42), (2.0, 1.24, 0.05), "interior")
    box(mesh, (0.52, 0, 0.70), (0.34, 1.18, 0.10), "interior")  # salpicadero
    for side in (1, -1):
        box(mesh, (-0.25, side * 0.31, 0.53), (0.46, 0.38, 0.14), "seat")
        box(mesh, (-0.52, side * 0.31, 0.76), (0.13, 0.40, 0.52), "seat", Matrix.Rotation(math.radians(-18), 3, "Y"))
        box(mesh, (-0.53, side * 0.31 - side * 0.0, 0.80), (0.135, 0.09, 0.40), "accent", Matrix.Rotation(math.radians(-18), 3, "Y"))
        tube(mesh, [(-0.66, side * 0.56, 0.45), (-0.64, side * 0.50, 1.10), (-0.64, side * 0.0, 1.14)], 0.028, "chrome", 8)
        tube(mesh, [(-0.64, side * 0.50, 1.08), (-1.12, side * 0.42, 0.72)], 0.025, "chrome", 8)
    # Conductor (lado izquierdo): casco y hombros
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=0.135)
    base = len(mesh.v)
    for v in bm.verts:
        mesh.vert(v.co + Vector((-0.26, 0.31, 0.98)))
    bm.verts.index_update()
    for f in bm.faces:
        c = f.calc_center_median()
        visor = c.x > 0.06 and -0.035 < c.z < 0.05
        stripe = abs(c.y) < 0.03 and c.z > 0.02
        mesh.face([base + v.index for v in f.verts], "trim" if visor else ("accent" if stripe else "helmet"))
    bm.free()
    box(mesh, (-0.34, 0.31, 0.77), (0.24, 0.46, 0.20), "trim", Matrix.Rotation(math.radians(-14), 3, "Y"))
    ring = [(0.24 - 0.06 * math.sin(a), 0.31 + 0.17 * math.cos(a), 0.74 + 0.16 * math.sin(a))
            for a in (math.tau * k / 24 for k in range(25))]
    tube(mesh, ring, 0.022, "trim", 8)


def details(mesh):
    for side in (1, -1):
        m = (lambda c: c) if side > 0 else mirrored
        # Faros: carcasa negra, lente y dos proyectores
        decal(mesh, m([(1.60, 0.47), (1.945, 0.33), (1.90, 0.66), (1.56, 0.735)]), "trim", 0.006)
        decal(mesh, m([(1.63, 0.50), (1.915, 0.375), (1.875, 0.635), (1.59, 0.705)]), "lamp_lens", 0.012)
        for px, py in ((1.80, 0.47), (1.72, 0.615)):
            circle = [(px + 0.052 * math.cos(a), side * py + 0.052 * math.sin(a)) for a in (math.tau * k / 20 for k in range(21))]
            centre = mesh.vert((px, side * py, surf(px, py) + 0.021))
            ids = [mesh.vert((x, y, surf(x, y) + 0.018)) for x, y in circle]
            for k in range(20):
                mesh.face([centre, ids[k], ids[k + 1]], "lamp_head")
        # Luz de día en ceja
        decal(mesh, m([(1.585, 0.735), (1.935, 0.645), (1.925, 0.675), (1.58, 0.765)]), "lamp_drl", 0.016, 14, 1)
        # Rejillas del capó
        decal(mesh, m([(1.12, 0.215), (1.50, 0.245), (1.46, 0.40), (1.10, 0.385)]), "trim", 0.006)
        for k in range(4):
            x = 1.17 + k * 0.085
            decal(mesh, m([(x, 0.225), (x + 0.028, 0.228), (x + 0.012, 0.39), (x - 0.016, 0.387)]), "carbon", 0.016, 3, 6)
        # Salida de aire en la aleta delantera
        decal(mesh, m([(0.74, 0.66), (0.93, 0.70), (0.90, 0.77), (0.72, 0.73)]), "trim", 0.007, 8, 4)
        # Retrovisores
        tube(mesh, [(0.50, side * 0.70, 0.80), (0.53, side * 0.84, 0.855), (0.54, side * 0.93, 0.875)], 0.022, "trim", 8)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=1.0)
        base = len(mesh.v)
        for v in bm.verts:
            mesh.vert((0.545 + v.co.x * 0.072, side * 0.975 + v.co.y * 0.125, 0.89 + v.co.z * 0.045))
        bm.verts.index_update()
        for f in bm.faces:
            c = f.calc_center_median()
            mesh.face([base + v.index for v in f.verts], "chrome" if c.x < -0.82 else ("accent" if abs(c.y) > 0.86 else "paint"))
        bm.free()
        # Manetas
        box(mesh, (-0.42, side * (half_width(-0.42) + 0.006), shoulder_z(-0.42) - 0.075), (0.17, 0.018, 0.028), "chrome")
        # Faldones
        box(mesh, (-0.07, side * 0.815, 0.175), (1.55, 0.09, 0.055), "carbon")
        box(mesh, (-0.07, side * 0.862, 0.168), (1.50, 0.012, 0.022), "accent")
        # Aletines atornillados (remaches)
        for ax in (AXLE_F, AXLE_R):
            for a in (0.35, 0.9, 1.57, 2.24, 2.79):
                x = ax + math.cos(a) * (ARCH_R + 0.045)
                z = min(WHEEL_R + math.sin(a) * (ARCH_R + 0.045), shoulder_z(x) - 0.03)
                box(mesh, (x, side * (half_width(x) + 0.008), z), (0.022, 0.014, 0.022), "chrome")
        # Canards
        box(mesh, (1.86, side * 0.775, 0.30), (0.24, 0.13, 0.014), "carbon", Matrix.Rotation(math.radians(side * -24), 3, "Z"))
        # Escapes y aletas del difusor
        tube(mesh, [(-1.92, side * 0.36, 0.30), (-2.19, side * 0.36, 0.30)], 0.062, "chrome", 14)
        tube(mesh, [(-2.12, side * 0.36, 0.30), (-2.195, side * 0.36, 0.30)], 0.045, "trim", 14)
        for yy in (0.16, 0.62):
            box(mesh, (-2.06, side * yy, 0.23), (0.26, 0.016, 0.13), "carbon")
        # Pilotos traseros sobre el borde de la cola
        decal(mesh, m([(-2.115, 0.30), (-2.02, 0.30), (-2.00, 0.70), (-2.105, 0.64)]), "lamp_tail", 0.016, 6, 10)
        decal(mesh, m([(-2.085, 0.34), (-2.05, 0.34), (-2.045, 0.62), (-2.08, 0.60)]), "lamp_tail_core", 0.024, 3, 8)
        # Alerón: soportes y derivas
        tube(mesh, [(-1.70, side * 0.45, 0.86), (-1.80, side * 0.45, 1.00), (-1.86, side * 0.45, 1.075)], 0.026, "trim", 8)
        box(mesh, (-1.885, side * 0.855, 1.085), (0.36, 0.022, 0.19), "carbon")
        box(mesh, (-1.885, side * 0.868, 1.10), (0.30, 0.006, 0.05), "accent")
    # Barra de piloto central
    decal(mesh, [(-2.11, -0.30), (-2.065, -0.30), (-2.065, 0.30), (-2.11, 0.30)], "lamp_tail", 0.012, 3, 14)
    # Entrada de aire central del capó y boca delantera
    decal(mesh, [(1.66, -0.19), (1.80, -0.15), (1.80, 0.15), (1.66, 0.19)], "trim", 0.008, 6, 8)
    box(mesh, (2.035, 0, 0.285), (0.03, 0.66, 0.13), "trim")
    for k in range(3):
        box(mesh, (2.055, 0, 0.25 + 0.035 * k), (0.012, 0.60, 0.010), "chrome")
    # Splitter
    pts = [(2.00, -0.80), (2.11, -0.55), (2.155, 0.0), (2.11, 0.55), (2.00, 0.80), (1.80, 0.80), (1.80, -0.80)]
    top = [mesh.vert((x, y, 0.165)) for x, y in pts]
    bot = [mesh.vert((x, y, 0.135)) for x, y in pts]
    mesh.face(top, "carbon")
    mesh.face(bot[::-1], "carbon")
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        mesh.face([top[i], bot[i], bot[j], top[j]], "carbon")
    box(mesh, (2.12, 0, 0.152), (0.02, 0.80, 0.020), "accent")
    box(mesh, (2.10, -0.46, 0.22), (0.07, 0.03, 0.05), "accent")  # anilla de remolque
    # Alerón: perfil
    prof = [(-1.74, 1.075), (-1.80, 1.102), (-1.90, 1.112), (-2.03, 1.128), (-2.04, 1.108), (-1.90, 1.078), (-1.80, 1.063)]
    ys = samples(-0.85, 0.85, 0.12)
    mesh.grid([[(x, y, z - 0.018 * (1 - (y / 0.85) ** 2) + 0.012) for y in ys] for x, z in prof + prof[:1]],
              lambda i, j: "carbon", flip=True)
    # Limpiaparabrisas, antena y aleta de techo
    tube(mesh, [(0.76, 0.34, 0.845), (0.66, 0.02, 0.93)], 0.009, "trim", 6)
    tube(mesh, [(0.76, -0.14, 0.845), (0.65, -0.44, 0.925)], 0.009, "trim", 6)
    tube(mesh, [(-0.60, -0.24, 1.21), (-0.90, -0.24, 1.33)], 0.008, "trim", 6)


def wheel(name, x, y, width, side):
    mesh = Mesh()
    seg = 56
    half = width / 2
    prof = [(-half + 0.012, 0.215), (-half, 0.25), (-half, 0.285), (-half + 0.022, 0.314), (-half + 0.05, WHEEL_R),
            (half - 0.05, WHEEL_R), (half - 0.022, 0.314), (half, 0.285), (half, 0.25), (half - 0.012, 0.215)]
    rows = []
    for k in range(seg + 1):
        a = math.tau * k / seg
        rows.append([(x + math.cos(a) * r, y + wy * side, WHEEL_R + math.sin(a) * r) for wy, r in prof])
    mesh.grid(rows, lambda i, j: "tread" if j == 4 else "rubber", flip=side > 0)
    # Dibujo de la banda: ranuras en espiga levantadas como tacos
    for k in range(28):
        a = math.tau * k / 28
        for half_side in (-1, 1):
            rot = Matrix.Rotation(-a + math.pi / 2, 3, "Y") @ Matrix.Rotation(math.radians(24 * half_side), 3, "Z")
            box(mesh, (x + math.cos(a) * (WHEEL_R + 0.001), y + half_side * (width * 0.19), WHEEL_R + math.sin(a) * (WHEEL_R + 0.001)),
                (0.034, width * 0.30, 0.008), "rubber", rot)
    face = y + side * (half - 0.035)

    def ring(r0, r1, yy, material, s=40):
        rows = [[(x + math.cos(math.tau * k / s) * r, yy, WHEEL_R + math.sin(math.tau * k / s) * r) for r in (r0, r1)]
                for k in range(s + 1)]
        mesh.grid(rows, lambda i, j: material, flip=side > 0)

    ring(0.196, 0.222, y + side * (half - 0.004), "rim")
    lip = [[(x + math.cos(math.tau * k / 40) * 0.205, y + side * dy, WHEEL_R + math.sin(math.tau * k / 40) * 0.205)
            for dy in (half - 0.004, half - 0.07)] for k in range(41)]
    mesh.grid(lip, lambda i, j: "rim", flip=side < 0)
    ring(0.0, 0.16, y - side * 0.01, "disc")
    ring(0.165, 0.215, y - side * 0.045, "trim")
    box(mesh, (x + 0.11, y + side * 0.02, WHEEL_R + 0.07), (0.09, 0.05, 0.13), "accent")
    for k in range(5):
        a = math.tau * k / 5
        for off in (-0.11, 0.11):
            a1 = a + off * 1.6
            p0 = Vector((x + math.cos(a) * 0.05, face, WHEEL_R + math.sin(a) * 0.05))
            p1 = Vector((x + math.cos(a1) * 0.205, face + side * 0.022, WHEEL_R + math.sin(a1) * 0.205))
            tube(mesh, [p0, p0.lerp(p1, 0.5), p1], 0.015, "rim", 6)
    ring(0.0, 0.062, face + side * 0.022, "chrome", 20)
    return mesh.build(name, origin=(x, y, WHEEL_R))


# ---------------------------------------------------------------- textura de pintura
def paint_textures():
    W, H = 2048, 1024
    sx = W / (UV_X1 - UV_X0)
    sy = H / UV_W

    def P(x, y):  # y positiva (izquierda) = arriba en la imagen
        return ((x - UV_X0) * sx, (UV_W / 2 - y) * sy)

    color = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    c = cairo.Context(color)
    lines = cairo.ImageSurface(cairo.FORMAT_A8, W, H)
    lc = cairo.Context(lines)

    def rgb(h):
        c.set_source_rgb(int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255)

    def poly(pts, col):
        rgb(col)
        c.move_to(*P(*pts[0]))
        for p in pts[1:]:
            c.line_to(*P(*p))
        c.close_path()
        c.fill()

    rgb("E9E4DA")
    c.paint()
    # Capó de carbono con trama
    hood = [(0.82, -0.56), (1.55, -0.50), (1.93, -0.27), (1.93, 0.27), (1.55, 0.50), (0.82, 0.56)]
    poly(hood, "17191E")
    c.save()
    c.move_to(*P(*hood[0]))
    for p in hood[1:]:
        c.line_to(*P(*p))
    c.clip()
    step = 11
    x0, y0 = P(0.8, 0.6)
    for iy in range(int((P(0.8, -0.6)[1] - y0) / step) + 1):
        for ix in range(int((P(1.96, 0)[0] - x0) / step) + 1):
            v = 40 if (ix + iy // 1) % 4 < 2 else 24
            c.set_source_rgb(v / 255, (v + 2) / 255, (v + 7) / 255)
            c.rectangle(x0 + ix * step, y0 + iy * step, step - 1.5, step - 1.5)
            c.fill()
    c.restore()
    # Franjas asimétricas: magenta ancha y cian fina, de morro a cola
    poly([(-2.16, 0.33), (2.08, 0.33), (2.08, 0.475), (-2.16, 0.475)], "FF2E78")
    poly([(-2.16, 0.505), (2.08, 0.505), (2.08, 0.54), (-2.16, 0.54)], "17C9D6")
    # Flancos: cuña magenta en la cadera trasera
    for s in (1, -1):
        poly([(-2.16, s * 1.1), (-0.55, s * 1.1), (-0.95, s * 0.76), (-2.16, s * 0.70)], "1B1E26")
        poly([(-0.55, s * 1.1), (-0.40, s * 1.1), (-0.80, s * 0.76), (-0.95, s * 0.76)], "FF2E78")
    # Dorsal en el techo
    cx, cy = P(-0.31, -0.02)
    c.save()
    c.translate(cx, cy)
    c.rotate(math.pi / 2)
    rgb("17191E")
    c.arc(0, 0, 0.245 * sy, 0, math.tau)
    c.fill()
    rgb("F4F1EA")
    c.select_font_face("DejaVu Sans", cairo.FONT_SLANT_ITALIC, cairo.FONT_WEIGHT_BOLD)
    c.set_font_size(0.27 * sy)
    ext = c.text_extents("27")
    c.move_to(-ext[2] / 2 - ext[0], -ext[3] / 2 - ext[1])
    c.show_text("27")
    c.restore()
    # Rotulación
    for text, x, y, size, col in (("KESTREL", -1.52, -0.05, 0.135, "17191E"), ("SLIDE DISTRICT", 1.02, -0.67, 0.072, "17191E")):
        tx, ty = P(x, y)
        c.save()
        c.translate(tx, ty)
        if text == "KESTREL":
            c.rotate(math.pi / 2)
        rgb(col)
        c.select_font_face("DejaVu Sans", cairo.FONT_SLANT_ITALIC, cairo.FONT_WEIGHT_BOLD)
        c.set_font_size(size * sy)
        ext = c.text_extents(text)
        c.move_to(-ext[2] / 2 - ext[0], -ext[3] / 2 - ext[1])
        c.show_text(text)
        c.restore()

    # Juntas de paneles (capó, puertas, maletero, paragolpes, tapa de gasolina)
    def line(pts, w=4.2):
        for surface_ctx, col in ((c, (0.05, 0.05, 0.07, 0.85)), (lc, (0, 0, 0, 1))):
            surface_ctx.set_source_rgba(*col)
            surface_ctx.set_line_width(w)
            surface_ctx.set_line_cap(cairo.LINE_CAP_ROUND)
            surface_ctx.set_line_join(cairo.LINE_JOIN_ROUND)
            surface_ctx.move_to(*P(*pts[0]))
            for p in pts[1:]:
                surface_ctx.line_to(*P(*p))
            surface_ctx.stroke()

    for s in (1, -1):
        line([(0.80, s * 0.585), (1.20, s * 0.56), (1.56, s * 0.50), (1.93, s * 0.29)])
        line([(1.50, s * 0.80), (1.60, s * 0.72), (1.95, s * 0.66)])  # paragolpes delantero
        line([(0.62, s * 0.68), (0.55, s * 0.95)])
        line([(-0.66, s * 0.71), (-0.62, s * 0.95)])
        line([(-1.27, s * 0.55), (-1.93, s * 0.60), (-1.97, s * 0.50)])
        line([(-1.96, s * 0.72), (-2.12, s * 0.74)])
    line([(1.93, -0.29), (1.95, 0), (1.93, 0.29)])
    line([(0.80, -0.585), (0.83, 0), (0.80, 0.585)])
    line([(-1.93, -0.60), (-1.95, 0), (-1.93, 0.60)])
    line([(-1.27, -0.55), (-1.29, 0), (-1.27, 0.55)])
    for surface_ctx in (c, lc):
        surface_ctx.set_source_rgba(0.05, 0.05, 0.07, 1)
        surface_ctx.set_line_width(4)
        surface_ctx.arc(*P(-0.98, -0.80), 0.062 * sx, 0, math.tau)
        surface_ctx.stroke()
    # Tornillos de capó
    for x, y in ((1.80, 0.27), (1.80, -0.27), (0.92, 0.50), (0.92, -0.50)):
        rgb("C9CCD2")
        c.arc(*P(x, y), 0.028 * sx, 0, math.tau)
        c.fill()
        rgb("33363D")
        c.arc(*P(x, y), 0.012 * sx, 0, math.tau)
        c.fill()

    os.makedirs(TEX, exist_ok=True)
    color.write_to_png(os.path.join(TEX, "kestrel_paint.png"))
    # Mapa de normales a partir de las juntas (ranuras)
    import cv2
    lines.flush()
    a = np.frombuffer(lines.get_data(), np.uint8).reshape(H, lines.get_stride())[:, :W]
    height = -cv2.GaussianBlur(a.astype(np.float32) / 255.0, (0, 0), 2.0)
    gx = cv2.Sobel(height, cv2.CV_32F, 1, 0, ksize=3) * 1.4
    gy = cv2.Sobel(height, cv2.CV_32F, 0, 1, ksize=3) * 1.4
    n = np.dstack((-gx, gy, np.ones_like(gx)))
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    img = ((n * 0.5 + 0.5) * 255).astype(np.uint8)
    cv2.imwrite(os.path.join(TEX, "kestrel_paint_n.png"), img[:, :, ::-1])


# ---------------------------------------------------------------- montaje
def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()
    paint_textures()
    os.makedirs(OUT, exist_ok=True)
    mat("paint", (1, 1, 1), 0.34, 0.25, coat=1.0, tex=os.path.join(TEX, "kestrel_paint.png"),
        ntex=os.path.join(TEX, "kestrel_paint_n.png"))
    mat("glass", (0.012, 0.025, 0.04), 0.04, 0.0, alpha=0.55)
    mat("trim", (0.012, 0.012, 0.014), 0.55)
    mat("carbon", (0.025, 0.027, 0.033), 0.28, 0.4, coat=0.8)
    mat("chrome", (0.62, 0.64, 0.68), 0.18, 1.0)
    mat("accent", (1.0, 0.027, 0.19), 0.35, 0.1, coat=0.6)
    mat("lamp_lens", (0.06, 0.08, 0.10), 0.05, 0.6)
    mat("lamp_head", (0.9, 0.93, 1.0), 0.1, 0.0, emit=(0.75, 0.86, 1.0), strength=5.0)
    mat("lamp_drl", (0.5, 0.95, 1.0), 0.2, 0.0, emit=(0.35, 0.9, 1.0), strength=3.0)
    mat("lamp_tail", (0.20, 0.002, 0.006), 0.12, 0.2, emit=(1.0, 0.01, 0.03), strength=0.7)
    mat("lamp_tail_core", (0.6, 0.01, 0.02), 0.1, 0.0, emit=(1.0, 0.06, 0.04), strength=2.0)
    mat("interior", (0.03, 0.032, 0.038), 0.8)
    mat("seat", (0.022, 0.022, 0.028), 0.9)
    mat("helmet", (0.75, 0.76, 0.78), 0.2, 0.1, coat=1.0)
    mat("rubber", (0.014, 0.014, 0.016), 0.82)
    mat("tread", (0.009, 0.009, 0.011), 0.92)
    mat("rim", (0.30, 0.20, 0.07), 0.3, 1.0)
    mat("disc", (0.22, 0.22, 0.23), 0.45, 1.0)

    mesh = Mesh()
    body(mesh)
    details(mesh)
    mesh.build("body")
    cab = Mesh()
    cabin(cab)
    cab.build("cabin", sharp_deg=32)
    inside = Mesh()
    interior(inside)
    inside.build("interior")
    wheel("wheel_FL", AXLE_F, TRACK_Y, 0.245, 1)
    wheel("wheel_FR", AXLE_F, -TRACK_Y, 0.245, -1)
    wheel("wheel_RL", AXLE_R, TRACK_Y + 0.02, 0.29, 1)
    wheel("wheel_RR", AXLE_R, -TRACK_Y - 0.02, 0.29, -1)


def export():
    path = os.path.join(OUT, "kestrel.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True, export_apply=True,
                              export_image_format="WEBP", export_image_quality=92)
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
    print("triangles", tris, "bytes", os.path.getsize(path))


def preview(folder):
    """Dos renders de Cycles para revisar la forma (no son del juego)."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "AgX"
    world = bpy.data.worlds.new("w")
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.03, 0.035, 0.05, 1)
    ground = Mesh()
    mat("ground", (0.035, 0.04, 0.05), 0.55)
    ground.face([ground.vert(p) for p in ((-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0))], "ground")
    ground.build("ground")
    for loc, col, e, size in (((3, 3, 4.5), (1.0, 0.60, 0.25), 260, 1.2), ((-4, -2.5, 3.5), (0.3, 0.85, 0.95), 160, 1.0),
                              ((-1, 3.5, 2.2), (1.0, 0.15, 0.45), 70, 2.5), ((1, -1, 6), (0.85, 0.9, 1.0), 120, 3.0)):
        light = bpy.data.lights.new("l", "AREA")
        light.color, light.energy, light.size = col, e, size
        ob = bpy.data.objects.new("l", light)
        ob.location = loc
        ob.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(ob)
    cam = bpy.data.cameras.new("c")
    ob = bpy.data.objects.new("c", cam)
    sc.collection.objects.link(ob)
    sc.camera = ob
    for name, loc, ortho, res in (("top", (0, 0, 10), 4.9, (1000, 500)), ("front34", (6.2, 4.6, 3.6), None, (1000, 600)),
                                  ("rear34", (-6.2, -4.4, 3.4), None, (1000, 600))):
        ob.location = loc
        if ortho:
            cam.type, cam.ortho_scale = "ORTHO", ortho
            ob.rotation_euler = (0, 0, 0)
        else:
            cam.type, cam.lens = "PERSP", 72
            ob.rotation_euler = (Vector((0, 0, 0.45)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        sc.render.resolution_x, sc.render.resolution_y = res
        sc.render.filepath = os.path.join(folder, f"{name}.png")
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    build()
    export()
    if "--preview" in sys.argv:
        preview(sys.argv[sys.argv.index("--preview") + 1])
