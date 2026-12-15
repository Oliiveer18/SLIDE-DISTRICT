"""
El mismo puerto de harbor.py exportado en 3D para la versión B, con la luz cocida por vértice.

Uso:  python3 tools/art/harbor3d.py [--samples-bake 64]
Salida: public/assets/harbor3d.bin  y  src/data/tracks/harbor3d.json

La geometría sale de la misma escena y la misma semilla que la imagen cenital de la versión A.
Las caras superiores usan esa misma imagen (idénticos píxeles en A y en B); los costados y la
estructura elevada llevan color por vértice, calculado con Cycles y pasado por el mismo revelado.
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import harbor as h  # noqa: E402  (importa bpy antes que mathutils)

import bpy  # noqa: E402
import cv2  # noqa: E402
import numpy as np  # noqa: E402

BAKE_SAMPLES = int(h.args.get("--samples-bake", 64))
TMP = h.TMP
CELL = 24.0
GRID = 0.9  # separación máxima entre vértices de un costado

# Menos polígonos en los neumáticos: a la distancia de la cámara no se distingue.
_torus = h.torus
h.torus = lambda x, y, z, R, r, material, seg=20, sub=8: _torus(x, y, z, R, r, material, min(seg, 14) if R < 1 else seg, min(sub, 6))


def warehouse_fronts():
    """Las naves necesitan fachada: desde arriba no se ve, con la cámara inclinada sí."""
    rib = h.mat("ribwall", "6a717c", 0.45, 0.4)
    win = h.mat("wallwin", "151b22", 0.1, 0.0, emit="ffd9a0", strength=2.0)
    dark = h.mat("wallwinoff", "10161d", 0.1, 0.3)
    band = h.mat("parapet", "565b64", 0.6)
    for x0, y0, x1, y1, height in ((47.0, -24.0, 62.0, -2.0, 4.2), (47.0, 1.0, 62.0, 18.0, 5.0), (48.5, 21.0, 62.0, 40.0, 3.6)):
        y = y0 + 0.6
        while y < y1 - 0.4:  # nervaduras de la pared oeste, la que mira a la pista
            h.box(x0 - 0.04, y, 0, 0.09, 0.12, height - 0.2, rib)
            y += 0.95
        x = x0 + 0.6
        while x < x1 - 0.4:  # pared sur
            h.box(x, y0 - 0.04, 0, 0.12, 0.09, height - 0.2, rib)
            x += 0.95
        h.box(x0 - 0.05, (y0 + y1) / 2, height - 1.25, 0.1, y1 - y0, 0.12, band)
        for k in range(int((y1 - y0 - 2) / 2.2)):
            h.box(x0 - 0.1, y0 + 1.6 + k * 2.2, height - 1.0, 0.06, 1.3, 0.55, win if h.rnd.random() < 0.45 else dark)
        for k in range(int((x1 - x0 - 2) / 2.2)):
            h.box(x0 + 1.6 + k * 2.2, y0 - 0.1, height - 1.0, 1.3, 0.06, 0.55, win if h.rnd.random() < 0.35 else dark)


# ---------------------------------------------------------------- extracción
def material_info(m):
    b = m.node_tree.nodes.get("Principled BSDF")
    color = np.array(b.inputs["Base Color"].default_value[:3], np.float32)
    strength = b.inputs["Emission Strength"].default_value
    emit = np.array(b.inputs["Emission Color"].default_value[:3], np.float32) * strength
    return color, emit, float(b.inputs["Metallic"].default_value)


def faces_of_scene():
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    over = set(h.OVERHEAD)
    faces = []
    for ob in bpy.context.scene.collection.all_objects:
        if ob.type not in ("MESH", "FONT") or ob.name in ("ground", "water"):
            continue
        ev = ob.evaluated_get(deps)
        me = ev.to_mesh()
        world = np.array(ob.matrix_world, np.float64)
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3]
        polys = [(co[list(p.vertices)], me.materials[p.material_index]) for p in me.polygons]
        ev.to_mesh_clear()
        if not polys:
            continue
        centre = co.mean(axis=0)
        normals = [np.cross(v, np.roll(v, -1, axis=0)).sum(axis=0) / 2 for v, _ in polys]
        flip = sum(float(np.dot(v.mean(axis=0) - centre, n)) for (v, _), n in zip(polys, normals)) < -1e-9
        for (v, m), n in zip(polys, normals):
            if flip:
                v, n = v[::-1], -n
            area = np.linalg.norm(n)
            if area < 1e-7:
                continue
            n = n / area
            if len(polys) <= 2 and abs(n[2]) > 0.75 and n[2] < 0:  # láminas sueltas: la cara buena mira arriba
                v, n = v[::-1], -n
            faces.append((v, n, m, ob in over))
    return faces


def grid_face(v, step):
    """Trocea un cuadrilátero para que la luz por vértice tenga resolución."""
    if len(v) != 4:
        tris = [(0, k, k + 1) for k in range(1, len(v) - 1)]
        return v, tris, None
    nu = max(1, int(math.ceil(max(np.linalg.norm(v[1] - v[0]), np.linalg.norm(v[2] - v[3])) / step)))
    nv = max(1, int(math.ceil(max(np.linalg.norm(v[3] - v[0]), np.linalg.norm(v[2] - v[1])) / step)))
    u = np.linspace(0, 1, nu + 1)[None, :, None]
    w = np.linspace(0, 1, nv + 1)[:, None, None]
    bottom = v[0] + (v[1] - v[0]) * u
    top = v[3] + (v[2] - v[3]) * u
    pts = (bottom + (top - bottom) * w).reshape(-1, 3)
    tris = []
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            b, c, d = a + 1, a + nu + 2, a + nu + 1
            tris += [(a, b, c), (a, c, d)]
    return pts, tris, (nv + 1, nu + 1)


def classify(n, over):
    if n[2] < -0.5:
        return None  # hacia abajo: ninguna cámara las ve (las de persecución sí ven los costados al norte)
    if over:
        return "over"
    return "top" if n[2] > 0.75 else "side"


# ---------------------------------------------------------------- cocido
def bake_material(name, emit):
    m = bpy.data.materials.new("bake_" + name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.22, 0.22, 0.22, 1)
    b.inputs["Roughness"].default_value = 1.0
    b.inputs["Specular IOR Level"].default_value = 0.0
    peak = float(emit.max())
    if peak > 0:
        b.inputs["Emission Color"].default_value = (*(emit / peak), 1)
        b.inputs["Emission Strength"].default_value = peak
    return m


def bake(verts, tris, tri_mat, materials):
    for ob in list(bpy.context.scene.collection.all_objects):
        if ob.type in ("MESH", "FONT") and ob.name != "ground":
            ob.hide_render = True
            ob.hide_set(True)
    me = bpy.data.meshes.new("baked")
    me.from_pydata(verts.tolist(), [], tris)
    for m in materials:
        me.materials.append(m)
    me.polygons.foreach_set("material_index", np.array(tri_mat, np.int32))
    attr = me.color_attributes.new("light", "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = attr
    ob = bpy.data.objects.new("baked", me)
    bpy.context.collection.objects.link(ob)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    sc = bpy.context.scene
    sc.cycles.samples = BAKE_SAMPLES
    sc.cycles.use_denoising = False
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
    out = np.empty(len(me.vertices) * 4, np.float32)
    me.color_attributes["light"].data.foreach_get("color", out)
    return out.reshape(-1, 4)[:, :3]


def develop(linear):
    """Pasa la radiancia lineal por el mismo revelado (AgX + exposición) que la imagen cenital."""
    width = 1024
    height = int(math.ceil(len(linear) / width))
    img = bpy.data.images.new("dev", width, height, alpha=True, float_buffer=True)
    buf = np.ones((height * width, 4), np.float32)
    buf[: len(linear), :3] = linear
    img.pixels.foreach_set(buf.ravel())
    path = f"{TMP}/vertex.png"
    img.save_render(path, scene=bpy.context.scene)
    out = cv2.imread(path)[::-1]  # Blender guarda la fila 0 abajo
    return out.reshape(-1, 3)[: len(linear), ::-1]  # RGB


def main():
    h.paint_ground()  # mismo orden que harbor.py: la semilla coloca cada objeto igual
    h.build_world()
    warehouse_fronts()
    for ob, z in h.SIGNS:
        # La imagen cenital ya trae el rótulo pintado en el tejado: si el cartel 3D flotara, se vería doble.
        ob.location.z = z
    sc = h.setup_render()
    faces = faces_of_scene()

    verts, tris, tri_mat, chunks = [], [], [], []
    materials, mat_index, info = [], {}, []
    total = 0
    for v, n, m, over in faces:
        if m.name not in mat_index:
            color, emit, metal = material_info(m)
            mat_index[m.name] = len(materials)
            info.append((color, emit, metal))
            materials.append(bake_material(m.name, emit))
        k = mat_index[m.name]
        kind = classify(n, over)
        pts, t, shape = grid_face(v, GRID if kind in ("side", "over") else 1e9)
        verts.append(pts)
        tris += [(a + total, b + total, c + total) for a, b, c in t]
        tri_mat += [k] * len(t)
        if kind:
            chunks.append((kind, total, len(pts), t, shape, k))
        total += len(pts)
    verts = np.vstack(verts)
    print("caras", len(faces), "vértices", len(verts), "triángulos", len(tris), flush=True)

    light = bake(verts, tris, tri_mat, materials)

    # Quita grano promediando dentro de cada rejilla y calcula la radiancia final.
    radiance = np.zeros_like(light)
    for kind, start, count, _, shape, k in chunks:
        if kind == "top":
            continue
        lv = light[start:start + count]
        if shape:
            g = lv.reshape(shape[0], shape[1], 3)
            g = cv2.blur(g.astype(np.float32), (3, 3), borderType=cv2.BORDER_REPLICATE).reshape(shape[0], shape[1], 3)
            lv = g.reshape(-1, 3)
        else:
            lv = np.broadcast_to(lv.mean(axis=0), lv.shape)
        color, emit, metal = info[k]
        radiance[start:start + count] = color * lv * (1.0 + 0.25 * metal) + lv * 0.006 + emit
    colors = develop(radiance)

    # Agrupa por tipo y celda para poder descartar lo que queda fuera de cámara.
    groups = {}
    for kind, start, count, t, _, _ in chunks:
        c = verts[start:start + count].mean(axis=0)
        key = (kind, int((c[0] - h.X0) // CELL), int((c[1] - h.Y0) // CELL))
        groups.setdefault(key, []).append((start, count, t))

    blob = bytearray()

    def push(array):
        while len(blob) % 4:
            blob.append(0)
        offset = len(blob)
        blob.extend(array.tobytes())
        return offset

    sections = []
    for (kind, _, _), items in sorted(groups.items()):
        index = np.concatenate([np.arange(s, s + c) for s, c, _ in items])
        local, base = [], 0
        for _, c, t in items:
            local.extend((a + base, b + base, d + base) for a, b, d in t)
            base += c
        p = verts[index]
        # Coordenadas de Three.js: (x, altura, -y)
        pos = np.stack([p[:, 0], p[:, 2], -p[:, 1]], axis=1)
        pos = np.clip(np.round(pos * 256), -32767, 32767).astype(np.int16)
        pos = np.hstack([pos, np.zeros((len(pos), 1), np.int16)])  # alineado a 4 bytes
        section = {"kind": kind, "vertices": len(p), "indices": len(local) * 3, "position": push(pos)}
        if kind == "top":
            uv = np.stack([(p[:, 0] - h.X0) / (h.X1 - h.X0), (p[:, 1] - h.Y0) / (h.Y1 - h.Y0)], axis=1)
            section["uv"] = push(np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16))
        else:
            rgba = np.full((len(p), 4), 255, np.uint8)
            rgba[:, :3] = colors[index]
            section["color"] = push(rgba)
        idx = np.array(local, np.uint16 if len(p) < 65536 else np.uint32)
        section["wide"] = idx.dtype == np.uint32
        section["index"] = push(idx)
        sections.append(section)

    os.makedirs(h.ASSETS, exist_ok=True)
    with open(os.path.join(h.ASSETS, "harbor3d.bin"), "wb") as f:
        f.write(blob)
    with open(os.path.join(h.DATA, "harbor3d.json"), "w") as f:
        json.dump({"unit": 1 / 256, "quay": -30.0, "water": -2.0, "sections": sections}, f, separators=(",", ":"))
    drawn = sum(s["indices"] for s in sections) // 3
    print("secciones", len(sections), "triángulos visibles", drawn, "bytes", len(blob), flush=True)


if __name__ == "__main__":
    main()
