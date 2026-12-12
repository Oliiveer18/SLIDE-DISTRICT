"""
Tramo portuario nocturno: circuito en bucle y todo lo que lo rodea, generado por código.
Todo el arte es original (geometría y texturas propias; no usa recursos externos).

Uso:  python3 tools/art/harbor.py [--ppm 32] [--samples 48] [--only base,over,mask,data] [--out DIR]
Salida: public/assets/harbor_*.webp  y  src/data/tracks/harbor.json

Coordenadas: metros, X = este, Y = norte, Z = arriba (las mismas que usa la simulación).
"""
import json
import math
import os
import random
import sys

import bpy  # debe ir antes que mathutils
import cairocffi as cairo
import cv2
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, "public", "assets")
DATA = os.path.join(ROOT, "src", "data", "tracks")

X0, X1, Y0, Y1 = -62.0, 62.0, -44.0, 40.0
ROAD_W = 11.0
WALL = ROAD_W / 2 + 0.45
CTRL = [(-26, -15), (-6, -15.5), (14, -16), (30, -13.5), (37.5, -3), (35.5, 9), (26, 16.5), (14, 13.5),
        (5, 6), (-5, 4.5), (-13, 11), (-24, 17), (-35, 12.5), (-39.5, 0), (-36, -11)]

args = dict(zip(sys.argv[1::2], sys.argv[2::2]))
PPM = float(args.get("--ppm", 32))
SAMPLES = int(args.get("--samples", 48))
ONLY = args.get("--only", "base,over,mask,data").split(",")
OUT = args.get("--out", ASSETS)
TMP = "/tmp/harbor"
rnd = random.Random(7)
rng = np.random.default_rng(7)


# ---------------------------------------------------------------- trazado
def catmull_closed(pts, n=40):
    out = []
    m = len(pts)
    for i in range(m):
        p0, p1, p2, p3 = (np.array(pts[(i + k - 1) % m], float) for k in range(4))
        t0 = 0.0
        t1 = t0 + np.linalg.norm(p1 - p0) ** 0.5
        t2 = t1 + np.linalg.norm(p2 - p1) ** 0.5
        t3 = t2 + np.linalg.norm(p3 - p2) ** 0.5
        for k in range(n):
            t = t1 + (t2 - t1) * k / n
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    return np.array(out)


def resample(poly, step):
    closed = np.vstack([poly, poly[:1]])
    seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    total = s[-1]
    n = int(round(total / step))
    q = np.arange(n) * total / n
    return np.stack([np.interp(q, s, closed[:, 0]), np.interp(q, s, closed[:, 1])], axis=1), total


CENTER, LENGTH = resample(catmull_closed(CTRL), 0.5)
TANGENT = np.roll(CENTER, -1, axis=0) - np.roll(CENTER, 1, axis=0)
TANGENT /= np.linalg.norm(TANGENT, axis=1, keepdims=True)
LEFT = np.stack([-TANGENT[:, 1], TANGENT[:, 0]], axis=1)
_ang = np.unwrap(np.arctan2(TANGENT[:, 1], TANGENT[:, 0]))
CURV = np.gradient(_ang) / (LENGTH / len(CENTER))
CURV[0] = CURV[1]
CURV[-1] = CURV[-2]
CURV = np.convolve(np.concatenate([CURV[-6:], CURV, CURV[:6]]), np.ones(13) / 13, mode="same")[6:-6]
OUTER = CENTER - LEFT * WALL  # el circuito se recorre en sentido antihorario: la izquierda es el interior
INNER = CENTER + LEFT * WALL


def dist_to_center(x, y):
    return float(np.sqrt(((CENTER - (x, y)) ** 2).sum(axis=1).min()))


# ---------------------------------------------------------------- suelo pintado
W_PX, H_PX = int((X1 - X0) * PPM), int((Y1 - Y0) * PPM)


JP_FONT = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"  # Noto Sans CJK (OFL), solo para pintar


def face_for(text, latin="DejaVu Sans"):
    return "Noto Sans CJK JP" if any(ord(ch) > 0x2E80 for ch in text) else latin


def PX(x, y):
    return ((x - X0) * PPM, (Y1 - y) * PPM)


def noise(scale_m, seed):
    g = np.random.default_rng(seed)
    gw, gh = max(2, int((X1 - X0) / scale_m)), max(2, int((Y1 - Y0) / scale_m))
    small = g.random((gh + 3, gw + 3)).astype(np.float32)
    big = cv2.resize(small, (int(W_PX * (gw + 3) / gw), int(H_PX * (gh + 3) / gh)), interpolation=cv2.INTER_CUBIC)
    return big[:H_PX, :W_PX]


class Canvas:
    def __init__(self):
        self.s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W_PX, H_PX)
        self.c = cairo.Context(self.s)

    def rgb(self, h, a=1.0):
        self.c.set_source_rgba(int(h[0:2], 16) / 255, int(h[2:4], 16) / 255, int(h[4:6], 16) / 255, a)

    def path(self, pts, close=False):
        self.c.move_to(*PX(*pts[0]))
        for p in pts[1:]:
            self.c.line_to(*PX(*p))
        if close:
            self.c.close_path()

    def stroke(self, pts, width_m, close=False, dash=None, cap=cairo.LINE_CAP_BUTT):
        self.c.set_line_width(width_m * PPM)
        self.c.set_line_cap(cap)
        self.c.set_line_join(cairo.LINE_JOIN_ROUND)
        self.c.set_dash([d * PPM for d in dash] if dash else [])
        self.path(pts, close)
        self.c.stroke()
        self.c.set_dash([])

    def fill(self, pts):
        self.path(pts, True)
        self.c.fill()

    def circle(self, x, y, r):
        self.c.arc(*PX(x, y), r * PPM, 0, math.tau)
        self.c.fill()

    def text(self, x, y, text, size_m, angle=0.0):
        c = self.c
        c.save()
        c.translate(*PX(x, y))
        c.rotate(-angle)
        c.select_font_face(face_for(text), cairo.FONT_SLANT_ITALIC, cairo.FONT_WEIGHT_BOLD)
        c.set_font_size(size_m * PPM)
        e = c.text_extents(text)
        c.move_to(-e[2] / 2 - e[0], -e[3] / 2 - e[1])
        c.show_text(text)
        c.restore()

    def bgr(self):
        self.s.flush()
        a = np.frombuffer(self.s.get_data(), np.uint8).reshape(H_PX, self.s.get_stride() // 4, 4)
        return a[:, :W_PX, :3].copy()

    def alpha(self):
        self.s.flush()
        a = np.frombuffer(self.s.get_data(), np.uint8).reshape(H_PX, self.s.get_stride() // 4, 4)
        return a[:, :W_PX, 3].copy()


def road_polygon_mask():
    m = Canvas()
    m.rgb("ffffff")
    m.stroke([tuple(p) for p in CENTER], ROAD_W + 0.9, close=True)
    return m.alpha().astype(np.float32) / 255


def paint_ground():
    cv = Canvas()
    c = cv.c
    center = [tuple(p) for p in CENTER]
    # Hormigón del muelle con losas
    cv.rgb("41454c")
    c.paint()
    for gx in np.arange(X0, X1, 4.0):
        for gy in np.arange(Y0, Y1, 4.0):
            v = rnd.uniform(-1, 1)
            cv.rgb("ffffff" if v > 0 else "000000", abs(v) * 0.055)
            cv.fill([(gx, gy), (gx + 4, gy), (gx + 4, gy + 4), (gx, gy + 4)])
    cv.rgb("101216", 0.75)
    for gx in np.arange(X0, X1, 4.0):
        cv.stroke([(gx, Y0), (gx, Y1)], 0.05)
    for gy in np.arange(Y0, Y1, 4.0):
        cv.stroke([(X0, gy), (X1, gy)], 0.05)
    # Marcas de almacén sobre el hormigón: zonas de carga numeradas y rayados amarillos
    zones = [(-22, -7.6, -15, -1.0, "A-07"), (16.5, -7.2, 25.5, -0.6, "A-12"), (22.5, 1.0, 31.5, 6.5, "B-03"),
             (-31.5, -1.5, -26, 5.5, "B-09"), (-6.5, -8.4, 3.5, -2.6, "C-01"), (-4, 15.5, 7, 20.5, "D-04"),
             (-45.5, -23, -41, -18, "E-02"), (15, -28, 28, -24, "Q-7"), (-16, -28.2, -2, -24.2, "Q-5")]
    for zx0, zy0, zx1, zy1, label in zones:
        cv.rgb("c69322", 0.75)
        cv.stroke([(zx0, zy0), (zx1, zy0), (zx1, zy1), (zx0, zy1)], 0.16, close=True)
        k = zx0
        while k < zx1 - 0.7:
            cv.stroke([(k, zy0), (k + 0.6, zy0 + 0.6)], 0.14)
            k += 0.8
        cv.rgb("d9d4c6", 0.5)
        cv.text((zx0 + zx1) / 2, (zy0 + zy1) / 2, label, 1.1)
    # Asfalto
    cv.rgb("2a2d35")
    cv.stroke(center, ROAD_W + 0.9, close=True)
    # Parches de reparación
    for _ in range(34):
        i = rnd.randrange(len(CENTER))
        p = CENTER[i] + LEFT[i] * rnd.uniform(-4, 4)
        t, n = TANGENT[i], LEFT[i]
        lx, ly = rnd.uniform(0.8, 3.2), rnd.uniform(0.5, 1.6)
        q = [p + t * lx + n * ly, p - t * lx + n * ly, p - t * lx - n * ly, p + t * lx - n * ly]
        cv.rgb(rnd.choice(["1c1f26", "333741", "22252d"]), 0.85)
        cv.fill([tuple(v) for v in q])
        cv.rgb("0c0d10", 0.8)
        cv.stroke([tuple(v) for v in q], 0.06, close=True)
    # Grietas selladas
    for _ in range(90):
        i = rnd.randrange(len(CENTER))
        p = CENTER[i] + LEFT[i] * rnd.uniform(-5, 5)
        a = rnd.uniform(0, math.tau)
        pts = [tuple(p)]
        for _k in range(rnd.randint(5, 14)):
            a += rnd.uniform(-0.6, 0.6)
            p = p + np.array((math.cos(a), math.sin(a))) * 0.3
            pts.append(tuple(p))
        cv.rgb("0b0c0f", 0.75)
        cv.stroke(pts, rnd.uniform(0.02, 0.055))
    # Goma vieja en la trazada
    for _ in range(46):
        i = rnd.randrange(len(CENTER))
        n = rnd.randint(14, 60)
        off = rnd.uniform(-3, 3)
        drift = rnd.uniform(-2.2, 2.2)
        for side in (-0.78, 0.78):
            pts = []
            for k in range(n):
                j = (i + k) % len(CENTER)
                o = off + drift * math.sin(math.pi * k / n) + side
                pts.append(tuple(CENTER[j] + LEFT[j] * max(-5.2, min(5.2, o))))
            cv.rgb("08090b", rnd.uniform(0.18, 0.4))
            cv.stroke(pts, 0.24, cap=cairo.LINE_CAP_ROUND)
    # Manchas de aceite
    for _ in range(130):
        x, y = rnd.uniform(X0, X1), rnd.uniform(Y0 + 14, Y1)
        r = rnd.uniform(0.15, 0.9)
        for k in range(4):
            cv.rgb("07080a", 0.13)
            cv.circle(x + rnd.uniform(-r, r) * .4, y + rnd.uniform(-r, r) * .4, r * (1 - k * 0.18))
    # Líneas de borde
    cv.rgb("d9d4c6", 0.9)
    for side in (-1, 1):
        cv.stroke([tuple(p) for p in CENTER + LEFT * side * (ROAD_W / 2 - 0.2)], 0.16, close=True)
    cv.rgb("d9d4c6", 0.30)
    cv.stroke(center, 0.12, close=True, dash=[1.6, 2.6])
    # Pianos en el interior y exterior de las curvas
    for i in range(0, len(CENTER) - 2, 2):
        k = CURV[i]
        if abs(k) < 0.055:
            continue
        side = 1 if k > 0 else -1
        a, b = CENTER[i] + LEFT[i] * side * (ROAD_W / 2 - 0.05), CENTER[i + 2] + LEFT[i + 2] * side * (ROAD_W / 2 - 0.05)
        d, e = CENTER[i + 2] + LEFT[i + 2] * side * (ROAD_W / 2 - 1.0), CENTER[i] + LEFT[i] * side * (ROAD_W / 2 - 1.0)
        cv.rgb("c2303f" if (i // 2) % 2 else "d8d2c4")
        cv.fill([tuple(a), tuple(b), tuple(d), tuple(e)])
    # Salida: damero y parrilla
    i0 = int(np.argmin(((CENTER - (-10, -15.4)) ** 2).sum(axis=1)))
    p, t, n = CENTER[i0], TANGENT[i0], LEFT[i0]
    for r in range(2):
        for k in range(20):
            if (r + k) % 2:
                continue
            o = p + n * (-ROAD_W / 2 + 0.25 + k * 0.525) + t * (r * 0.52)
            q = [o, o + t * 0.52, o + t * 0.52 + n * 0.525, o + n * 0.525]
            cv.rgb("e6e2d8")
            cv.fill([tuple(v) for v in q])
    ang = math.atan2(t[1], t[0])
    cv.rgb("3fe0e8", 0.75)
    for off, col in ((2.4, "3fe0e8"), (3.3, "ff3d81")):
        cv.rgb(col, 0.7)
        cv.stroke([tuple(p - t * off + n * (-ROAD_W / 2 + 0.3)), tuple(p - t * off + n * (ROAD_W / 2 - 0.3))], 0.28)
    # Raíles empotrados que cruzan la pista
    for xr in (-25.8, -23.9):
        cv.rgb("0a0b0d")
        cv.stroke([(xr, Y0 + 14), (xr, Y1)], 0.34)
        cv.rgb("8b8f98", 0.9)
        cv.stroke([(xr, Y0 + 14), (xr, Y1)], 0.09)
    # Franjas de peligro en el borde del muelle y plazas pintadas
    y_edge = -30.0
    x = X0
    while x < X1:
        cv.rgb("d89b1e", 0.9)
        cv.fill([(x, y_edge), (x + 0.6, y_edge), (x + 1.2, y_edge + 0.8), (x + 0.6, y_edge + 0.8)])
        x += 1.2
    cv.rgb("d9d4c6", 0.45)
    for k in range(9):
        cv.stroke([(-24 + k * 3.2, -8.6), (-22.8 + k * 3.2, -4.2)], 0.14)
    for k in range(7):
        cv.stroke([(-60 + k * 2.6, -16), (-60 + k * 2.6, -9)], 0.14)
    # Tapas y rejillas
    for _ in range(26):
        i = rnd.randrange(len(CENTER))
        p = CENTER[i] + LEFT[i] * rnd.uniform(-3.8, 3.8)
        cv.rgb("101216")
        cv.circle(p[0], p[1], 0.42)
        cv.rgb("3a3e47")
        cv.circle(p[0], p[1], 0.34)
        cv.rgb("101216")
        for k in range(-2, 3):
            cv.stroke([(p[0] - 0.24, p[1] + k * 0.11), (p[0] + 0.24, p[1] + k * 0.11)], 0.035)
    for i in range(5, len(CENTER), 29):
        for side in (-1,):
            p, t, n = CENTER[i] + LEFT[i] * side * (ROAD_W / 2 + 0.12), TANGENT[i], LEFT[i]
            cv.rgb("0a0b0d")
            cv.stroke([tuple(p - t * 0.5), tuple(p + t * 0.5)], 0.38)
            cv.rgb("5a5f69")
            for k in range(-4, 5):
                cv.stroke([tuple(p + t * k * 0.11 - n * 0.14), tuple(p + t * k * 0.11 + n * 0.14)], 0.035)

    # Rótulos pintados en la pista
    for target, text, size, col in (((8, -16), "SLIDE DISTRICT", 1.7, "d9d4c6"), ((37.5, 3), "ドリフト区域", 1.7, "ffb347"),
                                    ((0, 5), "第七埠頭", 1.9, "d9d4c6"), ((-39, 2), "徐行", 2.4, "ffb347")):
        i = int(np.argmin(((CENTER - target) ** 2).sum(axis=1)))
        cv.rgb(col, 0.55)
        a = math.atan2(TANGENT[i][1], TANGENT[i][0])
        if math.cos(a) < -0.2:
            a += math.pi
        cv.text(CENTER[i][0], CENTER[i][1], text, size, a)
    # Flechas de dirección
    for target in ((22, -15), (28, 16), (-20, 16)):
        i = int(np.argmin(((CENTER - target) ** 2).sum(axis=1)))
        p, t, n = CENTER[i], TANGENT[i], LEFT[i]
        for k in range(3):
            o = p + t * (k * 1.5)
            cv.rgb("d9d4c6", 0.6)
            cv.stroke([tuple(o - t * 0.6 + n * 1.3), tuple(o + t * 0.4), tuple(o - t * 0.6 - n * 1.3)], 0.34)
    img = cv.bgr().astype(np.float32)
    road = road_polygon_mask()
    grain = rng.random((H_PX, W_PX)).astype(np.float32)
    grain = cv2.GaussianBlur(grain, (0, 0), 0.7)
    grain = (grain - grain.mean()) / grain.std()
    mott = noise(2.2, 3) - 0.5
    big = noise(9.0, 4) - 0.5
    mod = 1 + grain * (0.055 + 0.045 * road) + mott * 0.20 + big * 0.22
    img *= mod[:, :, None]
    speck = (rng.random((H_PX, W_PX)) > 0.996).astype(np.float32) * road
    img += cv2.GaussianBlur(speck, (0, 0), 0.6)[:, :, None] * 90
    albedo = np.clip(img, 0, 255).astype(np.uint8)

    # Charcos: ruido de gran escala, más en los bordes de la pista
    wet_noise = noise(3.4, 11) * 0.55 + noise(1.3, 12) * 0.30 + noise(0.45, 13) * 0.15
    edge = Canvas()
    edge.rgb("ffffff")
    for side in (-1, 1):
        edge.stroke([tuple(p) for p in CENTER + LEFT * side * (ROAD_W / 2 - 1.0)], 2.4, close=True)
    edge_m = cv2.GaussianBlur(edge.alpha().astype(np.float32) / 255, (0, 0), PPM * 0.8)
    puddle = np.clip((wet_noise + edge_m * 0.14 - (0.725 + 0.05 * (1 - road))) / 0.05, 0, 1)
    damp = np.clip((wet_noise - 0.45) / 0.2, 0, 1)
    rough = 0.62 - road * 0.22 - damp * 0.14 - np.clip(grain, -1, 1) * 0.05
    rough = rough * (1 - puddle) + 0.07 * puddle
    height = grain * 0.35 * (1 - puddle) + mott * 2.0 * (1 - puddle)
    albedo = (albedo.astype(np.float32) * (1 - puddle[:, :, None] * 0.16) * (1 - damp[:, :, None] * 0.09)).astype(np.uint8)
    os.makedirs(TMP, exist_ok=True)
    cv2.imwrite(f"{TMP}/albedo.png", albedo)
    cv2.imwrite(f"{TMP}/rough.png", (np.clip(rough, 0, 1) * 255).astype(np.uint8))
    cv2.imwrite(f"{TMP}/height.png", np.clip(height * 40 + 128, 0, 255).astype(np.uint8))
    wet = np.clip(puddle * 1.0 + (damp * 0.35 + 0.22 * road) * (1 - puddle), 0, 1)
    cv2.imwrite(f"{TMP}/wet.png", (wet * 255).astype(np.uint8))


# ---------------------------------------------------------------- texturas de contenedor y tejado
def container_texture(path, base, label, seed):
    w, h = 768, 160
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h)
    c = cairo.Context(s)
    r, g, b = (int(base[i:i + 2], 16) / 255 for i in (0, 2, 4))
    c.set_source_rgb(r, g, b)
    c.paint()
    rd = random.Random(seed)
    for k in range(int(w / 16)):  # nervaduras pintadas
        c.set_source_rgba(1, 1, 1, 0.09)
        c.rectangle(k * 16, 6, 5, h - 12)
        c.fill()
        c.set_source_rgba(0, 0, 0, 0.17)
        c.rectangle(k * 16 + 8, 6, 4, h - 12)
        c.fill()
    c.select_font_face(face_for(label), cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    c.set_source_rgba(0.95, 0.93, 0.88, 0.8)
    c.set_font_size(64)
    c.move_to(46, 104)
    c.show_text(label)
    c.set_font_size(22)
    c.move_to(w - 200, 140)
    c.show_text(f"SDCU {rd.randint(100000, 999999)} {rd.randint(0, 9)}")
    for _ in range(260):
        x, y = rd.uniform(0, w), rd.uniform(0, h)
        c.set_source_rgba(0.28, 0.12, 0.05, rd.uniform(0.04, 0.22))
        c.arc(x, y, rd.uniform(1, 11), 0, math.tau)
        c.fill()
    for _ in range(60):
        c.set_source_rgba(0, 0, 0, rd.uniform(0.05, 0.2))
        x = rd.uniform(0, w)
        c.rectangle(x, 0 if rd.random() < 0.5 else h - 50, rd.uniform(2, 8), rd.uniform(14, 50))
        c.fill()
    s.write_to_png(path)


# ---------------------------------------------------------------- geometría
MATS = {}
OVERHEAD = []  # objetos que van en la capa elevada


def srgb(h):
    def lin(v):
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(h[i:i + 2], 16)) for i in (0, 2, 4))


def mat(name, color, rough=0.6, metal=0.0, emit=None, strength=0.0, tex=None):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*srgb(emit), 1)
        b.inputs["Emission Strength"].default_value = strength
    if tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(tex)
        nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    MATS[name] = m
    return m


def add(name, verts, faces, material, uvs=None, over=False, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(material)
    if uvs:
        layer = me.uv_layers.new(name="UVMap")
        for pi, poly in enumerate(me.polygons):
            for k, li in enumerate(poly.loop_indices):
                layer.data[li].uv = uvs[pi][k]
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if over:
        OVERHEAD.append(ob)
    return ob


_CUBE_V = [(dx, dy, dz) for dx in (-.5, .5) for dy in (-.5, .5) for dz in (-.5, .5)]
_CUBE_F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
_cache = {}


def box(x, y, z, sx, sy, sz, material, ang=0.0, over=False, tilt=None):
    """Caja centrada en (x, y) con base en z."""
    key = material.name
    if key not in _cache:
        me = bpy.data.meshes.new("cube_" + key)
        me.from_pydata(_CUBE_V, [], _CUBE_F)
        me.materials.append(material)
        _cache[key] = me
    ob = bpy.data.objects.new("b", _cache[key])
    ob.location = (x, y, z + sz / 2)
    ob.scale = (sx, sy, sz)
    ob.rotation_euler = (0, tilt or 0, ang)
    bpy.context.collection.objects.link(ob)
    if over:
        OVERHEAD.append(ob)
    return ob


def cyl(x, y, z, r, h, material, seg=20, over=False):
    verts, faces = [], []
    for k in range(seg):
        a = math.tau * k / seg
        verts += [(x + math.cos(a) * r, y + math.sin(a) * r, z), (x + math.cos(a) * r, y + math.sin(a) * r, z + h)]
    for k in range(seg):
        a, b = 2 * k, 2 * ((k + 1) % seg)
        faces.append((a, b, b + 1, a + 1))
    faces.append(tuple(2 * k + 1 for k in range(seg)))
    return add("cyl", verts, faces, material, over=over)


def torus(x, y, z, R, r, material, seg=20, sub=8):
    verts, faces = [], []
    for i in range(seg):
        a = math.tau * i / seg
        for j in range(sub):
            b = math.tau * j / sub
            rr = R + math.cos(b) * r
            verts.append((x + math.cos(a) * rr, y + math.sin(a) * rr, z + math.sin(b) * r))
    for i in range(seg):
        for j in range(sub):
            p, q = i * sub + j, ((i + 1) % seg) * sub + j
            faces.append((p, q, ((i + 1) % seg) * sub + (j + 1) % sub, i * sub + (j + 1) % sub))
    return add("torus", verts, faces, material, smooth=True)


def cable(p0, p1, sag, r, material, over=True, n=16):
    pts = []
    for k in range(n + 1):
        t = k / n
        p = Vector(p0).lerp(Vector(p1), t)
        p.z -= sag * 4 * t * (1 - t)
        pts.append(p)
    verts, faces = [], []
    for i, p in enumerate(pts):
        t = (pts[min(n, i + 1)] - pts[max(0, i - 1)]).normalized()
        u = t.orthogonal().normalized()
        w = t.cross(u)
        for k in range(5):
            a = math.tau * k / 5
            verts.append(tuple(p + (u * math.cos(a) + w * math.sin(a)) * r))
    for i in range(n):
        for k in range(5):
            a, b = i * 5 + k, i * 5 + (k + 1) % 5
            faces.append((a, b, b + 5, a + 5))
    add("cable", verts, faces, material, over=over)


def quad_uv(pts, material, uv=((0, 0), (1, 0), (1, 1), (0, 1)), over=False):
    return add("q", pts, [(0, 1, 2, 3)], material, uvs=[uv], over=over)


# ---------------------------------------------------------------- elementos
CONTAINER_COLORS = [("8e3b2b", "湾岸物流"), ("1f5c6e", "KAIRO LINE"), ("b0801f", "翠海運"), ("4a515c", "VOLTA CARGO"),
                    ("3d6b4f", "星野倉庫"), ("9a9a92", "HALCYON"), ("24395e", "潮見ライン"), ("7a2740", "SD FREIGHT")]


def container(x, y, ang, length, level=0, variant=None):
    v = variant if variant is not None else rnd.randrange(len(CONTAINER_COLORS))
    col, _ = CONTAINER_COLORS[v]
    body = mat(f"cont{v}", col, 0.45, 0.35)
    dark = mat(f"contd{v}", "%02x%02x%02x" % tuple(int(int(col[i:i + 2], 16) * 0.55) for i in (0, 2, 4)), 0.5, 0.35)
    top = mat(f"contt{v}", col, 0.42, 0.3, tex=f"{TMP}/cont{v}.png")
    w, h = 2.44, 2.55
    z = level * (h + 0.04)
    c, s = math.cos(ang), math.sin(ang)

    def P(lx, ly, lz):
        return (x + lx * c - ly * s, y + lx * s + ly * c, z + lz)

    box(x, y, z, length - 0.08, w - 0.08, h - 0.06, body, ang)
    hx, hy = length / 2, w / 2
    quad_uv([P(-hx + .12, -hy + .12, h - 0.012), P(hx - .12, -hy + .12, h - 0.012), P(hx - .12, hy - .12, h - 0.012),
             P(-hx + .12, hy - .12, h - 0.012)], top)
    n = int(length / 0.34)
    for k in range(n):
        lx = -hx + 0.3 + k * (length - 0.6) / (n - 1)
        px, py, pz = P(lx, 0, h - 0.045)
        for side in (-1, 1):
            px, py, pz = P(lx, side * (hy - 0.02), 0.14)
            box(px, py, pz, 0.14, 0.07, h - 0.36, body, ang)
    for side in (-1, 1):
        px, py, pz = P(0, side * (hy - 0.05), h - 0.12)
        box(px, py, pz, length, 0.11, 0.14, dark, ang)
        px, py, pz = P(side * (hx - 0.05), 0, h - 0.12)
        box(px, py, pz, 0.11, w, 0.14, dark, ang)
        for ly in (-hy + 0.08, hy - 0.08):
            px, py, pz = P(side * (hx - 0.08), ly, h - 0.02)
            box(px, py, pz, 0.18, 0.16, 0.05, mat("steel", "22252b", 0.4, 0.8), ang)
    for k in (-0.75, -0.3, 0.3, 0.75):
        px, py, pz = P(hx + 0.01, k, 0.1)
        box(px, py, pz, 0.05, 0.05, h - 0.25, mat("steel", "22252b", 0.4, 0.8), ang)


def stack(x, y, ang, length, levels):
    for lv in range(levels):
        container(x + rnd.uniform(-.12, .12) * (lv > 0), y + rnd.uniform(-.08, .08) * (lv > 0), ang, length, lv)


def jersey(x, y, ang, length, material):
    c, s = math.cos(ang), math.sin(ang)
    prof = [(-0.30, 0), (-0.30, 0.09), (-0.13, 0.30), (-0.09, 0.78), (0.09, 0.78), (0.13, 0.30), (0.30, 0.09), (0.30, 0)]
    verts = []
    for lx in (-length / 2, length / 2):
        for ly, lz in prof:
            verts.append((x + lx * c - ly * s, y + lx * s + ly * c, lz))
    n = len(prof)
    faces = [(i, i + n, i + n + 1, i + 1) for i in range(n - 1)]
    faces += [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
    add("jersey", verts, faces, material)


def tyres(x, y):
    black = mat("tyre", "14151a", 0.6)
    paint = mat("tyrew", rnd.choice(["b9b5aa", "a8303c"]), 0.55)
    for lv in range(3):
        torus(x + rnd.uniform(-.04, .04), y + rnd.uniform(-.04, .04), 0.14 + lv * 0.27, 0.30, 0.14, black if lv < 2 else paint)


def cone(x, y, fallen=False):
    orange = mat("cone", "e8641c", 0.45)
    white = mat("conew", "d8d8d0", 0.4)
    box(x, y, 0, 0.40, 0.40, 0.05, orange, rnd.uniform(0, 1))
    for k in range(5):
        cyl(x, y, 0.05 + k * 0.12, 0.15 - k * 0.025, 0.12, white if k == 2 else orange, 12)


def pallet(x, y, ang, n=1):
    wood = mat("wood", "7a5c3a", 0.75)
    for lv in range(n):
        for k in range(5):
            o = -0.48 + k * 0.24
            box(x + o * math.cos(ang), y + o * math.sin(ang), lv * 0.17 + 0.11, 0.17, 1.0, 0.03, wood, ang)
        for o in (-0.4, 0, 0.4):
            box(x - o * math.sin(ang), y + o * math.cos(ang), lv * 0.17, 1.14, 0.1, 0.11, wood, ang)


def drum(x, y, color=None):
    color = color or rnd.choice(["2b5f8f", "a63a2c", "c08a1c", "39404a"])
    m = mat("drum" + color, color, 0.35, 0.5)
    cyl(x, y, 0, 0.31, 0.9, m, 18)
    torus(x, y, 0.9, 0.29, 0.02, m, 18, 6)
    cyl(x + 0.12, y + 0.08, 0.9, 0.05, 0.03, mat("steel", "22252b", 0.4, 0.8), 8)


def vehicle(x, y, ang, color, kind="van"):
    c, s = math.cos(ang), math.sin(ang)

    def B(lx, ly, z, sx, sy, sz, m):
        box(x + lx * c - ly * s, y + lx * s + ly * c, z, sx, sy, sz, m, ang)

    paint = mat("veh" + color, color, 0.25, 0.4)
    glass = mat("vglass", "0b141c", 0.05, 0.3)
    tyre = mat("tyre", "14151a", 0.6)
    if kind == "van":
        for lx in (-1.5, 1.4):
            for ly in (-0.95, 0.95):
                B(lx, ly, 0, 0.72, 0.28, 0.66, tyre)
        B(-0.55, 0, 0.45, 3.3, 2.0, 1.75, paint)
        B(1.55, 0, 0.45, 1.0, 1.98, 1.05, paint)
        B(1.22, 0, 1.45, 0.5, 1.82, 0.55, glass)
        for k in range(6):
            B(-1.9 + k * 0.5, 0, 2.2, 0.08, 1.7, 0.05, mat("steel", "22252b", 0.4, 0.8))
        for ly in (-0.7, 0.7):
            B(2.07, ly, 0.85, 0.06, 0.3, 0.16, mat("vlamp", "cfd8e0", 0.1))
    elif kind == "truck":
        for lx in (-4.6, -3.4, 2.0, 4.6):
            for ly in (-1.05, 1.05):
                B(lx, ly, 0, 0.95, 0.38, 0.95, tyre)
        B(4.2, 0, 0.75, 2.2, 2.45, 2.3, paint)
        B(5.32, 0, 1.95, 0.08, 2.2, 0.75, glass)
        B(4.0, 0, 3.05, 1.4, 1.9, 0.25, paint)
        B(-1.2, 0, 1.0, 8.4, 2.3, 0.2, mat("steel", "22252b", 0.4, 0.8))
        container(x - 1.6 * c, y - 1.6 * s, ang, 6.1, 0) if False else None
        for k in range(24):
            B(-5.2 + k * 0.34, 0, 1.2, 0.2, 2.2, 0.06, mat("wood", "7a5c3a", 0.75))
        for k in range(3):
            B(-3.8 + k * 2.2, rnd.uniform(-.25, .25), 1.26, 1.7, 1.6, rnd.uniform(0.6, 1.1),
              mat("tarp" + str(k), ["2e4a62", "5a5f55", "6b3a2e"][k], 0.6))
    else:  # carretilla
        yellow = mat("fork", "d79a14", 0.35, 0.3)
        for lx in (-0.7, 0.7):
            for ly in (-0.62, 0.62):
                B(lx, ly, 0, 0.6, 0.3, 0.6, tyre)
        B(-0.25, 0, 0.3, 1.9, 1.2, 0.75, yellow)
        B(-1.0, 0, 1.05, 0.45, 1.2, 0.3, yellow)
        for lx in (-0.75, 0.45):
            for ly in (-0.52, 0.52):
                B(lx, ly, 1.0, 0.07, 0.07, 1.2, tyre)
        for ly in (-0.5, -0.25, 0, 0.25, 0.5):
            B(-0.15, ly, 2.2, 1.35, 0.07, 0.06, tyre)
        for ly in (-0.35, 0.35):
            B(1.55, ly, 0.08, 1.25, 0.13, 0.06, mat("steel", "22252b", 0.4, 0.8))
            B(0.93, ly, 0, 0.1, 0.1, 2.4, mat("steel", "22252b", 0.4, 0.8))


def warehouse(x0, y0, x1, y1, h, color, skylights=True):
    roof = mat("roof" + color, color, 0.42, 0.55)
    rib = mat("rib" + color, "%02x%02x%02x" % tuple(min(255, int(int(color[i:i + 2], 16) * 1.3)) for i in (0, 2, 4)), 0.4, 0.55)
    edge = mat("parapet", "565b64", 0.6)
    cx, cy, w, d = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
    box(cx, cy, 0, w, d, h, roof)
    k = y0 + 0.5
    while k < y1 - 0.3:
        box(cx, k, h, w - 0.5, 0.09, 0.07, rib)
        k += 0.62
    for yy in (y0 + 0.15, y1 - 0.15):
        box(cx, yy, h, w, 0.3, 0.35, edge)
    for xx in (x0 + 0.15, x1 - 0.15):
        box(xx, cy, h, 0.3, d, 0.35, edge)
    if skylights:
        glow = mat("skylight", "1c2730", 0.1, 0.0, emit="ffc978", strength=1.4)
        dim = mat("skylightoff", "14202a", 0.06, 0.4)
        yy = y0 + 2.4
        while yy < y1 - 2:
            m = glow if rnd.random() < 0.4 else dim
            box(cx - w * 0.18, yy, h + 0.05, 1.6, 0.9, 0.16, m)
            for k2 in range(3):
                box(cx - w * 0.18 - 0.8 + 0.8 * k2, yy, h + 0.2, 0.06, 0.94, 0.04, edge)
            yy += 3.4
    # Máquinas de aire, conductos y chimeneas
    ac = mat("ac", "7c828c", 0.45, 0.6)
    fan = mat("fan", "15171c", 0.5, 0.4)
    yy = y0 + 2.0
    while yy < y1 - 2.5:
        ax = cx + w * 0.22 + rnd.uniform(-1, 1)
        box(ax, yy, h + 0.05, 2.0, 1.4, 0.85, ac)
        for dx in (-0.5, 0.5):
            cyl(ax + dx, yy, h + 0.9, 0.42, 0.04, fan, 18)
            for a in range(4):
                box(ax + dx, yy, h + 0.94, 0.78, 0.07, 0.02, ac, a * math.pi / 4)
        cable((ax, yy + 0.7, h + 0.35), (ax - 2.2, yy + 1.4, h + 0.35), 0.0, 0.16, ac, over=False, n=2)
        yy += rnd.uniform(4.6, 6.5)
    for _ in range(int(w * d / 40)):
        xx, yy = rnd.uniform(x0 + 1, x1 - 1), rnd.uniform(y0 + 1, y1 - 1)
        cyl(xx, yy, h, rnd.uniform(0.12, 0.28), rnd.uniform(0.3, 0.7), ac, 12)


LAMPS = []  # para el juego: posición, color y radio de luz


def light(kind, x, y, z, color, power, size=0.4, spot=None, target=None):
    data = bpy.data.lights.new("l", kind)
    data.color = srgb(color)
    data.energy = power
    if kind == "AREA":
        data.size = size
    else:
        data.shadow_soft_size = size
    if spot:
        data.spot_size = spot
        data.spot_blend = 0.7
    ob = bpy.data.objects.new("l", data)
    ob.location = (x, y, z)
    if target:
        ob.rotation_euler = (Vector(target) - Vector((x, y, z))).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(ob)
    return ob


def lamp_post(x, y, tx, ty, color="ffb347", power=1900, h=8.0):
    pole = mat("pole", "3a3f48", 0.4, 0.8)
    cyl(x, y, 0, 0.22, 0.25, pole, 10)
    cyl(x, y, 0.25, 0.09, h - 0.25, pole, 8, over=True)
    d = Vector((tx - x, ty - y, 0))
    d = d.normalized() * min(2.2, d.length)
    a = math.atan2(d.y, d.x)
    box(x + d.x / 2, y + d.y / 2, h, d.length, 0.12, 0.10, pole, a, over=True)
    hx, hy = x + d.x, y + d.y
    box(hx, hy, h - 0.02, 0.85, 0.40, 0.16, pole, a, over=True)
    box(hx, hy, h + 0.141, 0.50, 0.20, 0.02, mat("head" + color, "202020", 0.3, 0, emit=color, strength=9), a, over=True)
    light("POINT", hx, hy, h - 0.35, color, power, 0.35)
    LAMPS.append({"x": round(hx, 2), "y": round(hy, 2), "z": h, "color": "#" + color, "power": round(power / 1900, 2)})


def mast(x, y, targets, color="bfe8ff"):
    pole = mat("pole", "3a3f48", 0.4, 0.8)
    h = 11.0
    box(x, y, 0, 0.7, 0.7, 0.4, mat("parapet", "565b64", 0.6))
    cyl(x, y, 0.4, 0.16, h, pole, 10, over=True)
    box(x, y, h + 0.4, 1.8, 0.25, 0.2, pole, over=True)
    for k, (tx, ty) in enumerate(targets):
        ox = -0.6 + k * 1.2
        box(x + ox, y, h + 0.6, 0.45, 0.4, 0.2, pole, over=True)
        box(x + ox, y, h + 0.801, 0.3, 0.26, 0.02, mat("head" + color, "202020", 0.3, 0, emit=color, strength=10), over=True)
        light("SPOT", x + ox, y - 0.3, h + 0.3, color, 3400, 0.5, spot=math.radians(95), target=(tx, ty, 0))
    LAMPS.append({"x": x, "y": y, "z": h, "color": "#" + color, "power": 1.0})


def build_world():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()
    _cache.clear()
    os.makedirs(TMP, exist_ok=True)
    for i, (col, label) in enumerate(CONTAINER_COLORS):
        container_texture(f"{TMP}/cont{i}.png", col, label, i)

    # Suelo (hasta el borde del muelle)
    ground = bpy.data.materials.new("ground")
    ground.use_nodes = True
    nt = ground.node_tree
    b = nt.nodes["Principled BSDF"]
    imgs = {}
    for name in ("albedo", "rough", "height"):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(f"{TMP}/{name}.png")
        if name != "albedo":
            t.image.colorspace_settings.name = "Non-Color"
        imgs[name] = t
    nt.links.new(imgs["albedo"].outputs["Color"], b.inputs["Base Color"])
    nt.links.new(imgs["rough"].outputs["Color"], b.inputs["Roughness"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.6
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(imgs["height"].outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Specular IOR Level"].default_value = 0.7
    QUAY = -30.0
    v0 = (QUAY - Y0) / (Y1 - Y0)
    add("ground", [(X0, QUAY, 0), (X1, QUAY, 0), (X1, Y1, 0), (X0, Y1, 0)], [(0, 1, 2, 3)], ground,
        uvs=[((0, v0), (1, v0), (1, 1), (0, 1))])

    # Muelle: canto, defensas y agua
    conc = mat("quay", "3b3f46", 0.7)
    box(0, QUAY - 0.25, -2.4, X1 - X0, 0.5, 2.55, conc)
    steel = mat("steel", "22252b", 0.4, 0.8)
    for x in np.arange(X0 + 3, X1, 6.5):
        cyl(x, QUAY + 1.5, 0, 0.30, 0.5, mat("bollard", "c9911d", 0.4, 0.5), 14)
        cyl(x, QUAY + 1.5, 0.5, 0.40, 0.14, mat("bollard", "c9911d", 0.4, 0.5), 14)
        for k in range(3):
            torus(x + 2.8, QUAY - 0.62, -0.5 - k * 0.45, 0.42, 0.17, mat("tyre", "14151a", 0.6), 16, 8)
    water = bpy.data.materials.new("water")
    water.use_nodes = True
    nt = water.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb("06202c"), 1)
    b.inputs["Roughness"].default_value = 0.06
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 0.9
    nz.inputs["Detail"].default_value = 3
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.35
    nt.links.new(nz.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    add("water", [(X0, Y0, -2.0), (X1, Y0, -2.0), (X1, QUAY - 0.4, -2.0), (X0, QUAY - 0.4, -2.0)], [(0, 1, 2, 3)], water)

    ship(-52, 6, QUAY - 1.6)
    barge(20, QUAY - 2.2)

    barriers()
    infield()
    north_yard()
    east_side()
    loading_doors()
    west_side()
    quay_props()
    overhead_structures()
    lamps_and_ambient()


def ship(xa, xb, ytop):
    hull = mat("hull", "5a1f22", 0.5, 0.3)
    deck = mat("deck", "2f4a45", 0.6, 0.3)
    white = mat("shipwhite", "b8bcc0", 0.4, 0.2)
    steel = mat("steel", "22252b", 0.4, 0.8)
    yb = Y0 - 4
    cyh = ytop - 6.2
    pts = [(xa, cyh - 6), (xa, ytop - 0.8), (xa + 1.5, ytop), (xb - 9, ytop), (xb - 3, ytop - 2.4), (xb, cyh)]
    pts += [(xb - 3, cyh - 4), (xb - 9, yb), (xa + 1.5, yb)]
    n = len(pts)
    verts = [(x, y, -2.0) for x, y in pts] + [(x, y, 0.8) for x, y in pts]
    faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    add("hull", verts, faces, hull)
    add("deck", [(x, y, 0.55) for x, y in pts], [tuple(range(n))], deck)
    # Barandillas
    for i in range(n):
        a, b = Vector((*pts[i], 0)), Vector((*pts[(i + 1) % n], 0))
        cable((a.x, a.y, 1.55), (b.x, b.y, 1.55), 0, 0.045, white, over=False, n=2)
        L = (b - a).length
        for k in range(int(L / 1.3) + 1):
            p = a.lerp(b, k * 1.3 / max(L, 0.1))
            cyl(p.x, p.y, 0.8, 0.04, 0.75, white, 6)
    # Escotillas y carga
    for k in range(4):
        hx = xa + 17 + k * 8.2
        box(hx, ytop - 5.0, 0.55, 6.8, 6.0, 0.45, mat("hatch", "3c4650", 0.45, 0.5))
        for j in range(7):
            box(hx - 2.9 + j * 0.97, ytop - 5.0, 1.0, 0.16, 5.7, 0.08, steel)
        cyl(hx + 4.1, ytop - 2.0, 0.55, 0.24, 1.0, white, 10)
        cyl(hx + 4.1, ytop - 8.0, 0.55, 0.24, 1.0, white, 10)
    # Puente
    box(xa + 6.5, ytop - 5.2, 0.55, 8.0, 8.4, 3.4, white)
    box(xa + 6.0, ytop - 5.2, 3.95, 5.4, 6.6, 1.9, white)
    win = mat("shipwin", "0d1a24", 0.05, 0.3, emit="ffd9a0", strength=2.2)
    for k in range(9):
        box(xa + 8.75, ytop - 8.0 + k * 0.7, 5.0, 0.12, 0.45, 0.6, win)
    box(xa + 4.0, ytop - 5.2, 5.85, 1.8, 2.2, 1.6, mat("funnel", "b0801f", 0.45, 0.3))
    light("POINT", xa + 11.5, ytop - 4, 4.0, "ffd9a0", 260, 0.4)


def barge(xa, ytop):
    steel = mat("steel", "22252b", 0.4, 0.8)
    box(xa + 14, ytop - 3.6, -2.0, 28, 7.0, 2.3, mat("barge", "2c333c", 0.55, 0.4))
    for k in range(5):
        container(xa + 3.5 + k * 5.2 + rnd.uniform(-.2, .2), ytop - 3.6 + rnd.uniform(-.5, .5), math.pi / 2, 6.1, 0)
    for x in np.arange(xa + 0.6, xa + 27.6, 1.5):
        for y in (ytop - 0.3, ytop - 6.9):
            cyl(x, y, 0.3, 0.05, 0.6, steel, 6)


def barriers():
    conc = mat("barrier", "8d9096", 0.6)
    red = mat("barrier_r", "b72f3b", 0.45)
    white = mat("barrier_w", "cfccc2", 0.45)
    cyanm = mat("barrier_c", "17a7b4", 0.4)
    for name, poly, side in (("outer", OUTER, -1), ("inner", INNER, 1)):
        closed = np.vstack([poly, poly[:1]])
        seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
        s = np.concatenate([[0], np.cumsum(seg)])
        total = s[-1]
        d, k = 0.0, 0
        while d < total - 0.6:
            L = 1.9
            a = np.array([np.interp(d, s, closed[:, 0]), np.interp(d, s, closed[:, 1])])
            b = np.array([np.interp(d + L, s, closed[:, 0]), np.interp(d + L, s, closed[:, 1])])
            m = (a + b) / 2
            i = int(np.argmin(((CENTER - m) ** 2).sum(axis=1)))
            curv = CURV[i]
            out = -LEFT[i] * (1 if side < 0 else -1)
            pos = m + out * 0.28
            ang = math.atan2(b[1] - a[1], b[0] - a[0])
            crosses_rail = -27.2 < m[0] < -22.6
            if abs(curv) > 0.07 and (side < 0) == (curv > 0):
                for j in range(3):
                    p = a + (b - a) * (j + 0.5) / 3 + out * 0.45
                    tyres(p[0], p[1])
            else:
                if abs(curv) > 0.045:
                    material = red if k % 2 else white
                else:
                    material = cyanm if k % 11 == 5 else conc
                jersey(pos[0] + rnd.uniform(-.03, .03), pos[1] + rnd.uniform(-.03, .03),
                       ang + rnd.uniform(-.02, .02), L - 0.08, material)
                if k % 4 == 0 and not crosses_rail:
                    box(pos[0], pos[1], 0.78, 0.22, 0.14, 0.08,
                        mat("refl", "3a2a10", 0.2, 0, emit="ffb347" if side < 0 else "3fe0e8", strength=2.5), ang)
            d += L
            k += 1


def clear_of_track(x, y, r):
    return dist_to_center(x, y) > WALL + 0.9 + r


def scatter_small(cx, cy, rx, ry, n):
    placed = 0
    for _ in range(n * 8):
        if placed >= n:
            break
        x, y = cx + rnd.uniform(-rx, rx), cy + rnd.uniform(-ry, ry)
        if not clear_of_track(x, y, 0.6):
            continue
        kind = rnd.choice(["pallet", "drum", "drum", "cone", "pallet", "box", "tyre"])
        if kind == "pallet":
            pallet(x, y, rnd.uniform(0, 3.1), rnd.randint(1, 3))
        elif kind == "drum":
            for j in range(rnd.randint(1, 4)):
                drum(x + (j % 2) * 0.66, y + (j // 2) * 0.66)
        elif kind == "cone":
            cone(x, y)
        elif kind == "tyre":
            torus(x, y, 0.14, 0.30, 0.14, mat("tyre", "14151a", 0.6))
        else:
            box(x, y, 0, rnd.uniform(.6, 1.4), rnd.uniform(.6, 1.2), rnd.uniform(.4, 1.0),
                mat("crate", "6e5436", 0.7), rnd.uniform(0, 3.1))
        placed += 1


def infield():
    # Franja interior: oficina, contenedores, carretilla y material
    office = mat("office", "c3c0b6", 0.5)
    box(9.0, -5.0, 0, 6.2, 3.0, 2.6, office)
    box(9.0, -5.0, 2.6, 6.5, 3.3, 0.16, mat("parapet", "565b64", 0.6))
    win = mat("officewin", "1a1a1a", 0.1, 0, emit="ffd59a", strength=4)
    for k in range(5):
        box(6.6 + k * 1.2, -6.56, 1.0, 0.8, 0.06, 0.8, win)
        box(6.6 + k * 1.2, -3.44, 1.0, 0.8, 0.06, 0.8, win)
    box(12.25, -5.0, 0, 0.3, 0.9, 2.1, mat("door", "24395e", 0.5))
    box(8.0, -4.4, 2.76, 1.6, 1.0, 0.6, mat("ac", "7c828c", 0.45, 0.6))
    light("AREA", 9.0, -7.0, 1.8, "ffd59a", 60, 4.0, target=(9, -9, 0))
    stack(-19, -4.0, 0.03, 6.1, 2)
    stack(-12.2, -5.2, 0.12, 6.1, 1)
    stack(20.5, -4.2, -0.05, 12.2, 1)
    stack(21, -1.5, -0.05, 6.1, 2) if clear_of_track(21, -1.5, 3) else None
    vehicle(-2.0, -5.6, 0.5, "d79a14", "forklift")
    pallet(0.2, -4.3, 0.5, 2)
    vehicle(-27.0, -3.0, 1.75, "c9ced6", "van")
    vehicle(27.5, -6.5, 2.4, "1f5c6e", "van") if clear_of_track(27.5, -6.5, 2.5) else None
    for cx, cy in ((-7, -2.8), (2.8, -7.4), (15.3, -6.8), (-23, -7.2), (-30, 3), (29, 2.5), (-15, -0.5), (15, -0.3)):
        scatter_small(cx, cy, 2.6, 1.8, 6)
    for cx, cy in ((27, 4), (31, -1), (25.5, 8), (-28.5, 6), (-32, -2.5), (23.5, 0.5), (-9, -7.5), (5.5, -7.6),
                   (12.5, -8.2), (-25, -0.5), (-13, 1.5), (30, -5)):
        scatter_small(cx, cy, 1.6, 1.4, 4)
    for x, y, a in ((27.5, 3.0, 1.35), (-29.0, 2.5, 1.62)):
        if clear_of_track(x, y, 3.2):
            stack(x, y, a, 6.1, 1)
    # Carretes de cable
    for x, y in ((-6.0, -6.8), (-4.4, -6.2), (16.5, -2.0)):
        if clear_of_track(x, y, 1.0):
            cyl(x, y, 0, 0.95, 0.14, mat("wood", "7a5c3a", 0.75), 24)
            cyl(x, y, 0.14, 0.55, 0.7, mat("cableblk", "101115", 0.5), 24)
            cyl(x, y, 0.84, 0.95, 0.14, mat("wood", "7a5c3a", 0.75), 24)
            cyl(x, y, 0.98, 0.16, 0.05, mat("steel", "22252b", 0.4, 0.8), 12)
    # Valla baja
    fence = mat("fence", "6c727c", 0.45, 0.7)
    for k in range(26):
        x = -9.0 + k * 0.55
        if clear_of_track(x, -1.6, 0.2):
            box(x, -1.6, 0, 0.07, 0.07, 1.2, fence)
            box(x + 0.27, -1.6, 1.0, 0.55, 0.05, 0.05, fence)


def north_yard():
    # Patio de contenedores en filas con pasillos
    for row, y in enumerate((26.6, 29.9, 35.6, 38.9)):
        x = -44.0 + rnd.uniform(0, 2)
        while x < 40:
            L = rnd.choice([6.1, 6.1, 12.2])
            cx = x + L / 2
            if clear_of_track(cx, y, 1.6) and rnd.random() > 0.08:
                stack(cx, y, rnd.uniform(-.012, .012), L, rnd.choice([1, 1, 2, 2, 3]) if row else rnd.choice([1, 1, 2]))
            x += L + rnd.choice([0.25, 0.25, 0.9])
    for x in (-40, -8, 0.5, 9):
        for y in (19.5, 22.7):
            if clear_of_track(x, y, 3.4):
                stack(x + rnd.uniform(-.5, .5), y, rnd.uniform(-.03, .03), 6.1, rnd.choice([1, 2]))
    vehicle(3, 15.0, 0.06, "24395e", "truck") if clear_of_track(3, 15.0, 3.0) else None
    vehicle(-6.0, 14.0, 2.9, "d79a14", "forklift")
    for cx, cy in ((-3, 17), (8, 18), (-12, 22), (18, 23), (-44, 22), (44, 24), (-20, 23.6), (30, 23.4)):
        scatter_small(cx, cy, 3.5, 1.6, 7)


def east_side():
    warehouse(47.0, -24.0, 62.0, -2.0, 4.2, "39444f")
    warehouse(47.0, 1.0, 62.0, 18.0, 5.0, "4f3b36")
    warehouse(48.5, 21.0, 62.0, 40.0, 3.6, "35443f", skylights=False)
    for y in (-20, -14, 6, 12):
        scatter_small(45.6, y, 0.7, 2.2, 3)
    vehicle(45.6, -0.5, 1.6, "a8303c", "van")
    # Depósitos sobre el tercer tejado
    for y in (26, 32):
        cyl(55, y, 3.6, 2.2, 1.6, mat("tank", "8a9099", 0.35, 0.7), 36)
        torus(55, y, 5.2, 2.1, 0.08, mat("steel", "22252b", 0.4, 0.8), 36, 6)
    # Rótulo de neón en el tejado
    cyan = mat("neonc", "101010", 0.3, 0, emit="3fe0e8", strength=14)
    mag = mat("neonm", "101010", 0.3, 0, emit="ff3d81", strength=14)
    for text, y, size, m in (("SLIDE", 11.6, 2.6, cyan), ("DISTRICT", 8.6, 1.9, mag)):
        cu = bpy.data.curves.new(text, "FONT")
        cu.body = text
        cu.size = size
        cu.extrude = 0.06
        cu.align_x = "CENTER"
        cu.materials.append(m)
        ob = bpy.data.objects.new(text, cu)
        ob.location = (51.6, y, 5.5)
        bpy.context.collection.objects.link(ob)
        SIGNS.append((ob, 5.1))
    japanese_signs()
    light("AREA", 51.6, 10.2, 7.0, "3fe0e8", 110, 4.0)
    light("AREA", 51.6, 8.0, 6.6, "ff3d81", 90, 4.0)
    LAMPS.append({"x": 51.6, "y": 11.6, "z": 5.5, "color": "#3fe0e8", "power": 0.7})
    LAMPS.append({"x": 51.6, "y": 8.6, "z": 5.5, "color": "#ff3d81", "power": 0.7})


SIGNS = []  # (objeto, altura pegada al tejado) para la versión 3D


def neon_text(text, x, y, z, size, material):
    cu = bpy.data.curves.new("jp", "FONT")
    cu.body = text
    cu.font = bpy.data.fonts.load(JP_FONT, check_existing=True)
    cu.size = size
    cu.extrude = 0.06
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.materials.append(material)
    ob = bpy.data.objects.new("jp", cu)
    ob.location = (x, y, z)
    bpy.context.collection.objects.link(ob)
    return ob


def japanese_signs():
    """Rótulos luminosos sobre tejados: el distrito habla japonés. Nombres inventados."""
    panel = mat("signpanel", "0d1017", 0.35, 0.3)
    colors = {"m": "ff3d81", "c": "3fe0e8", "a": "ffb347", "w": "f2efe8"}
    mats = {k: mat("jp" + k, "101010", 0.3, 0, emit=v, strength=11 if k != "w" else 6) for k, v in colors.items()}
    for text, x, y, roof, size, color, glow in (
        ("湾岸ガレージ", 52.6, -10.0, 4.2, 1.55, "a", "ffb347"),
        ("深夜整備工場", 52.6, -19.0, 4.2, 1.35, "w", "cfe6ff"),
        ("スライド地区", 51.6, 4.2, 5.0, 1.3, "w", "cfe6ff"),
        ("夜走会", 9.0, -5.0, 2.76, 1.25, "m", "ff3d81"),
        ("潮見埠頭", 52.0, 23.0, 3.6, 1.5, "c", "3fe0e8"),
    ):
        top = roof + 1.1
        width = len(text) * size + 0.7
        SIGNS.append((box(x, y, top, width, size + 0.6, 0.12, panel), roof + 0.04))
        for dx in (-width / 2 + 0.12, width / 2 - 0.12):
            SIGNS.append((box(x + dx, y, top + 0.12, 0.08, size + 0.6, 0.05, mats[color]), roof + 0.1))
        SIGNS.append((neon_text(text, x, y, top + 0.2, size, mats[color]), roof + 0.14))
        for dx in (-width / 2 + 0.3, width / 2 - 0.3):
            box(x + dx, y, roof, 0.14, 0.14, 1.1, mat("steel", "22252b", 0.4, 0.8))
        light("AREA", x, y - 0.4, top + 1.2, glow, 45, width * 0.6)
        LAMPS.append({"x": x, "y": y, "z": top, "color": "#" + glow, "power": 0.45})


def loading_doors():
    frame = mat("parapet", "565b64", 0.6)
    lit = mat("dock", "2a2018", 0.6, 0, emit="ffcf8a", strength=2.4)
    for y in (-19.0, -8.0, 7.0, 14.0, 30.0):
        x = 46.9 if y < 20 else 48.4
        box(x, y, 0, 0.25, 3.4, 0.05, lit)
        box(x - 0.45, y, 3.05, 1.3, 4.0, 0.14, frame)
        box(x - 1.4, y, 0.01, 1.9, 3.2, 0.012, mat("dockfloor", "8a7a5c", 0.5))
        light("AREA", x - 0.55, y, 2.8, "ffcf8a", 95, 2.6, target=(x - 2.0, y, 0))
        LAMPS.append({"x": x - 0.6, "y": y, "z": 3.0, "color": "#ffcf8a", "power": 0.4})


def west_side():
    tank = mat("tank", "8a9099", 0.35, 0.7)
    steel = mat("steel", "22252b", 0.4, 0.8)
    for y in (8.0, 19.0):
        cyl(-55, y, 0, 4.6, 4.0, tank, 48)
        torus(-55, y, 4.0, 4.5, 0.12, steel, 48, 6)
        cyl(-55, y, 4.0, 1.2, 0.35, tank, 28)
        for k in range(16):
            a = math.tau * k / 16
            box(-55 + math.cos(a) * 2.9, y + math.sin(a) * 2.9, 4.0, 3.2, 0.09, 0.05, steel, a)
        torus(-55, y, 4.45, 4.45, 0.05, mat("bollard", "c9911d", 0.4, 0.5), 48, 6)
    pipe = [mat("pipe_a", "7c828c", 0.3, 0.8), mat("pipe_b", "8e3b2b", 0.45, 0.5), mat("pipe_c", "c9911d", 0.4, 0.5)]
    for k, m in enumerate(pipe):
        x = -48.6 + k * 0.75
        cable((x, -4, 1.3), (x, 30, 1.3), 0, 0.27 - k * 0.04, m, over=False, n=2)
    for y in np.arange(-4, 31, 3.4):
        box(-47.9, y, 0, 2.8, 0.25, 1.05, steel)
    vehicle(-52.5, -6.0, 0.02, "c9ced6", "truck")
    for k in range(4):
        if k != 2:
            vehicle(-58.7 + k * 2.6, -12.5, 1.57, ["4a515c", "8e3b2b", "c9ced6", "24395e"][k], "van")
    stack(-54, -20.5, 0.06, 12.2, 2)
    stack(-55, -24.5, 0.0, 12.2, 1)
    stack(-52, 30, 1.57, 12.2, 2)
    stack(-57, 32, 1.57, 12.2, 3)
    for cx, cy in ((-47, -16), (-46, -23), (-55, 0), (-45, 33)):
        scatter_small(cx, cy, 2.5, 2.0, 7)


def quay_props():
    for cx in (-40, -27, -12, 3, 17, 31, 43, 55):
        if clear_of_track(cx, -25.5, 2.5):
            scatter_small(cx, -25.8, 4.0, 2.0, 6)
    stack(-36, -26.2, 0.02, 6.1, 1) if clear_of_track(-36, -26.2, 3) else None
    stack(46, -26.5, -0.03, 12.2, 2)
    vehicle(24.0, -26.0, 3.05, "d79a14", "forklift")
    # Cabos de amarre
    rope = mat("rope", "8a7a58", 0.8)
    for x in (-49, -36, -23, -10, 3):
        cable((x, -28.5, 0.55), (x + rnd.uniform(-3, 3), -32.0, 0.8), 0.35, 0.07, rope, over=False)
    # Raíles de la grúa del muelle
    steel = mat("steel", "22252b", 0.4, 0.8)
    for y in (-23.4, -28.8):
        box(0, y, 0, X1 - X0, 0.14, 0.09, steel)


def trolley(x, y, z):
    """Carro de la grúa: bastidor, motores, tambor de cable y franjas de aviso."""
    steel = mat("steel", "22252b", 0.4, 0.8)
    body = mat("trolley", "8a9099", 0.45, 0.5)
    yellow = mat("crane", "d79a14", 0.4, 0.4)
    black = mat("cableblk", "101115", 0.5)
    box(x, y, z, 3.4, 1.8, 0.35, body, over=True)
    for side in (-1, 1):
        for k in range(10):  # franjas amarillas y negras en los dos cantos
            box(x - 1.53 + k * 0.34, y + side * 0.82, z + 0.351, 0.34, 0.16, 0.03, yellow if k % 2 else black, over=True)
        box(x + side * 1.64, y, z + 0.35, 0.12, 1.8, 0.12, yellow, over=True)
        box(x + side * 1.05, y, z + 0.35, 0.8, 1.1, 0.42, steel, over=True)  # motores
        for k in range(4):
            box(x + side * 1.05 - 0.27 + k * 0.18, y, z + 0.77, 0.07, 0.95, 0.03, body, over=True)
    for k in range(7):  # tambor de cable
        box(x - 0.42 + k * 0.14, y, z + 0.35, 0.09, 1.3, 0.34 if k % 6 else 0.5, black if k % 6 else yellow, over=True)
    box(x, y, z + 0.69, 0.12, 0.12, 0.14, mat("beacon_a", "302000", 0.3, 0, emit="ffb347", strength=9), over=True)


def overhead_structures():
    steel = mat("steel", "22252b", 0.4, 0.8)
    yellow = mat("crane", "d79a14", 0.4, 0.4)
    # Grúa pórtico sobre la recta norte
    gx = 25.0
    ya, yb = 5.0, 24.6
    for y in (ya, yb):
        for dx in (-1.5, 1.5):
            box(gx + dx, y, 0, 0.55, 0.55, 9.0, yellow, over=True)
        box(gx, y, 0.4, 4.2, 0.5, 0.45, yellow, over=True)
        for dx in (-2.1, 2.1):
            box(gx + dx, y, 0, 0.9, 0.55, 0.45, steel)
    for dx in (-1.5, 1.5):
        box(gx + dx, (ya + yb) / 2, 9.0, 0.45, yb - ya + 1.4, 0.55, yellow, over=True)
    y = ya
    flip = 1
    while y < yb - 0.1:
        step = 1.9
        a = math.atan2(step * flip, 3.0)
        box(gx, y + step / 2, 9.15, math.hypot(3.0, step), 0.14, 0.14, yellow, a, over=True)
        box(gx, y, 9.15, 3.0, 0.16, 0.16, yellow, over=True)
        y += step
        flip *= -1
    trolley(gx, 19.0, 9.55)
    box(gx + 1.2, 19.0, 9.0, 0.9, 1.1, 0.9, mat("cab", "c3c0b6", 0.35), over=True)
    for y in (ya, yb):
        box(gx, y, 9.6, 0.3, 0.3, 0.3, mat("beacon", "300a0a", 0.3, 0, emit="ff3030", strength=8), over=True)
    # Puente de tuberías al oeste
    for k, m in enumerate((mat("pipe_a", "7c828c", 0.3, 0.8), mat("pipe_b", "8e3b2b", 0.45, 0.5))):
        cable((-47.5, -7.2 + k * 0.7, 5.6), (-31.5, -5.2 + k * 0.7, 5.6), 0, 0.24, m, over=True, n=2)
    for x, y in ((-47.3, -6.8), (-31.8, -4.9)):
        box(x, y, 0, 0.5, 1.4, 5.4, steel, over=True)


def lamps_and_ambient():
    # Farolas alrededor del trazado
    spots = [(-30, -22.6), (-9, -23), (12, -23.4), (33, -21.0), (44.6, -8), (43.6, 12), (31, 23.6), (11, 21.4),
             (-9, 19.0), (-19, 24.6), (-38, 21), (-46.4, 3), (-43.5, -16)]
    for x, y in spots:
        d = ((CENTER - (x, y)) ** 2).sum(axis=1)
        tx, ty = CENTER[int(np.argmin(d))]
        lamp_post(x, y, tx, ty)
    for x, y in ((-1.5, -2.2), (-22.5, 1.5), (17.5, -7.8)):
        d = ((CENTER - (x, y)) ** 2).sum(axis=1)
        tx, ty = CENTER[int(np.argmin(d))]
        lamp_post(x, y, tx, ty, "ffc47a", 1000, 6.0)
    mast(-28, 33, [(-36, 14), (-18, 18)])
    mast(12, 33, [(0, 8), (20, 18)])
    mast(40, -27, [(30, -15), (46, -22)], "7fe8ff")
    mast(-44, -27, [(-38, -10), (-30, -30)], "7fe8ff")
    mast(-6, -27, [(-14, -15), (6, -16)], "cfe6ff")
    # Acentos de color
    for x, y, col, p in ((-19, -7.4, "ff3d81", 90), (-12, -2.6, "ff3d81", 60), (21, -7.2, "3fe0e8", 110),
                         (-52, -2, "3fe0e8", 160), (-4, 24.5, "ff3d81", 120), (30, -25, "ff3d81", 90)):
        light("POINT", x, y, 2.6, col, p, 0.25)
        LAMPS.append({"x": x, "y": y, "z": 2.6, "color": "#" + col, "power": 0.45})
    world = bpy.data.worlds.new("w")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*srgb("27344f"), 1)
    bg.inputs["Strength"].default_value = 2.2
    moon = bpy.data.lights.new("moon", "SUN")
    moon.color = srgb("8fb0ff")
    moon.energy = 0.55
    moon.angle = math.radians(4)
    ob = bpy.data.objects.new("moon", moon)
    ob.rotation_euler = (math.radians(-38), math.radians(32), 0)
    bpy.context.collection.objects.link(ob)


# ---------------------------------------------------------------- render
def setup_render():
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.samples = SAMPLES
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.025
    cy.use_denoising = True
    cy.max_bounces = 4
    cy.diffuse_bounces = 2
    cy.glossy_bounces = 3
    cy.sample_clamp_indirect = 6.0
    cy.use_light_tree = True
    sc.render.use_persistent_data = False
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.view_settings.exposure = float(args.get("--exposure", 1.2))
    cam = bpy.data.cameras.new("c")
    cam.type = "ORTHO"
    cam.ortho_scale = X1 - X0
    ob = bpy.data.objects.new("c", cam)
    ob.location = ((X0 + X1) / 2, (Y0 + Y1) / 2, 80)
    bpy.context.collection.objects.link(ob)
    sc.camera = ob
    sc.render.resolution_x, sc.render.resolution_y = W_PX, H_PX
    sc.render.image_settings.file_format = "PNG"
    return sc


def render_to(path):
    if "--crop" in args:
        cx0, cy0, cx1, cy1 = (float(v) for v in args["--crop"].split(","))
        r = bpy.context.scene.render
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_x = (cx0 - X0) / (X1 - X0), (cx1 - X0) / (X1 - X0)
        r.border_min_y, r.border_max_y = (cy0 - Y0) / (Y1 - Y0), (cy1 - Y0) / (Y1 - Y0)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def render_base(sc):
    for ob in OVERHEAD:
        ob.visible_camera = False
    sc.render.film_transparent = False
    render_to(f"{TMP}/base.png")
    img = cv2.imread(f"{TMP}/base.png")
    os.makedirs(OUT, exist_ok=True)
    cv2.imwrite(f"{OUT}/harbor_base.webp", img, [cv2.IMWRITE_WEBP_QUALITY, 86])


def render_over(sc):
    keep = set(OVERHEAD)
    for ob in bpy.context.scene.collection.all_objects:
        if ob.type in ("MESH", "FONT"):
            ob.visible_camera = ob in keep
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    render_to(f"{TMP}/over.png")
    img = cv2.imread(f"{TMP}/over.png", cv2.IMREAD_UNCHANGED)
    cv2.imwrite(f"{OUT}/harbor_over.webp", img, [cv2.IMWRITE_WEBP_QUALITY, 88])


def render_mask(sc):
    """R = humedad del suelo visible, G = agua. Los objetos quedan a cero."""
    def emission(name, tex=None, color=(0, 0, 0)):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (*color, 1)
        if tex:
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = bpy.data.images.load(tex)
            t.image.colorspace_settings.name = "Non-Color"
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            comb = nt.nodes.new("ShaderNodeCombineColor")
            nt.links.new(t.outputs["Color"], sep.inputs["Color"])
            nt.links.new(sep.outputs["Red"], comb.inputs["Red"])
            nt.links.new(comb.outputs["Color"], em.inputs["Color"])
        nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
        return m

    black = emission("k")
    ground = emission("g", tex=f"{TMP}/wet.png")
    water = emission("w", color=(0, 1, 0))
    for ob in bpy.context.scene.collection.all_objects:
        if ob.type not in ("MESH", "FONT"):
            continue
        ob.visible_camera = ob not in OVERHEAD
        target = ground if ob.name == "ground" else water if ob.name == "water" else black
        for i in range(len(ob.data.materials)):
            ob.material_slots[i].link = "OBJECT"
            ob.material_slots[i].material = target
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "Raw"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0
    sc.cycles.samples = 2
    sc.cycles.use_denoising = False
    sc.render.image_settings.color_mode = "RGB"
    sc.render.resolution_percentage = 25
    render_to(f"{TMP}/mask.png")
    img = cv2.imread(f"{TMP}/mask.png")
    cv2.imwrite(f"{OUT}/harbor_mask.webp", img, [cv2.IMWRITE_WEBP_QUALITY, 92])
    sc.render.resolution_percentage = 100


def write_data():
    os.makedirs(DATA, exist_ok=True)
    r = lambda poly: [[round(float(x), 2), round(float(y), 2)] for x, y in poly]
    i0 = int(np.argmin(((CENTER - (-17, -15.3)) ** 2).sum(axis=1)))
    data = {
        "id": "harbor",
        "name": "Muelle 7",
        "bounds": [X0, Y0, X1, Y1],
        "length": round(float(LENGTH), 1),
        "roadWidth": ROAD_W,
        "center": r(CENTER[::4]),
        "walls": [r(OUTER[::2]), r(INNER[::2])],
        "start": {"x": round(float(CENTER[i0][0]), 2), "y": round(float(CENTER[i0][1]), 2),
                  "heading": round(math.atan2(TANGENT[i0][1], TANGENT[i0][0]), 4)},
        "lamps": LAMPS,
    }
    with open(os.path.join(DATA, "harbor.json"), "w") as f:
        json.dump(data, f, separators=(",", ":"))


if __name__ == "__main__":
    print("longitud", round(float(LENGTH), 1), "radio mínimo", round(float(1 / np.abs(CURV).max()), 1))
    paint_ground()
    build_world()
    sc = setup_render()
    if "data" in ONLY:
        write_data()
    if "base" in ONLY:
        render_base(sc)
    if "over" in ONLY:
        render_over(sc)
    if "mask" in ONLY:
        render_mask(sc)
    print("objetos", len(bpy.context.scene.collection.all_objects), "lámparas", len(LAMPS))
