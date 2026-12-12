"""
Sprites del Kestrel para la versión A (2D), renderizados desde el mismo modelo que usa la versión B.

Uso:  python3 tools/art/car_sprites.py
Salida: public/assets/car2d_{albedo,normal,mask,light}.webp y src/data/cars/kestrel_sprites.json

Capas: carrocería sin ruedas, rueda delantera y rueda trasera. El juego las ilumina en directo con
el mapa de normales (normales en ejes del coche: X morro, Y izquierda, Z arriba).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import car_kestrel as car  # noqa: E402  (importa bpy)

import bpy  # noqa: E402
import cv2  # noqa: E402
import numpy as np  # noqa: E402

TMP = "/tmp/sprites"
PPM = 213.34  # píxeles por metro del sprite
BODY = (4.8, 2.4)
WHEEL = (0.75, 0.375)
ATLAS = (1024, 640)


def emission(name, setup):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    setup(nt, em, out)
    return m


def image_node(nt, path, data=False):
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(path, check_existing=True)
    if data:
        t.image.colorspace_settings.name = "Non-Color"
    return t


def with_ao(nt, em, source):
    """Oclusión ambiental cocida en el color: da volumen a rejillas, juntas e interior."""
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.28
    ao.samples = 8
    mix = nt.nodes.new("ShaderNodeMapRange")
    mix.inputs["From Min"].default_value = 0.0
    mix.inputs["From Max"].default_value = 1.0
    mix.inputs["To Min"].default_value = 0.35
    mix.inputs["To Max"].default_value = 1.0
    nt.links.new(ao.outputs["AO"], mix.inputs["Value"])
    mul = nt.nodes.new("ShaderNodeVectorMath")
    mul.operation = "SCALE"
    if isinstance(source, tuple):
        mul.inputs[0].default_value = source
    else:
        nt.links.new(source, mul.inputs[0])
    nt.links.new(mix.outputs["Result"], mul.inputs["Scale"])
    nt.links.new(mul.outputs["Vector"], em.inputs["Color"])


def base_color(material):
    return tuple(material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value[:3])


def pass_materials(kind, originals):
    """Un material sustituto por cada material original, según la capa que se renderiza."""
    out = {}
    paint_tex = os.path.join(car.TEX, "kestrel_paint.png")
    paint_n = os.path.join(car.TEX, "kestrel_paint_n.png")
    for name, color in originals.items():
        def setup(nt, em, outn, name=name, color=color):
            if kind == "albedo":
                if name == "paint":
                    with_ao(nt, em, image_node(nt, paint_tex).outputs["Color"])
                elif name == "glass":
                    em.inputs["Color"].default_value = (0.006, 0.014, 0.028, 1)
                    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
                    mix = nt.nodes.new("ShaderNodeMixShader")
                    mix.inputs["Fac"].default_value = 0.55
                    nt.links.new(tr.outputs["BSDF"], mix.inputs[1])
                    nt.links.new(em.outputs["Emission"], mix.inputs[2])
                    nt.links.new(mix.outputs["Shader"], outn.inputs["Surface"])
                elif name.startswith("lamp"):
                    em.inputs["Color"].default_value = (*color, 1)
                else:
                    with_ao(nt, em, color)
            elif kind == "normal":
                if name == "paint":
                    nm = nt.nodes.new("ShaderNodeNormalMap")
                    nt.links.new(image_node(nt, paint_n, True).outputs["Color"], nm.inputs["Color"])
                    source = nm.outputs["Normal"]
                else:
                    source = nt.nodes.new("ShaderNodeNewGeometry").outputs["Normal"]
                half = nt.nodes.new("ShaderNodeVectorMath")
                half.operation = "MULTIPLY_ADD"
                nt.links.new(source, half.inputs[0])
                half.inputs[1].default_value = (0.5, 0.5, 0.5)
                half.inputs[2].default_value = (0.5, 0.5, 0.5)
                nt.links.new(half.outputs["Vector"], em.inputs["Color"])
            elif kind == "mask":  # R pintura, G cristal, B metal
                rgb = {"paint": (1, 0, 0), "accent": (1, 0, 0), "helmet": (1, 0, 0), "glass": (0, 1, 0),
                       "lamp_lens": (0, 1, 0), "chrome": (0, 0, 1), "rim": (0, 0, 1), "carbon": (0.55, 0, 0.45)}
                em.inputs["Color"].default_value = (*rgb.get(name, (0, 0, 0)), 1)
            else:  # luces: R pilotos, G faros, B luz de día
                rgb = {"lamp_tail": (0.6, 0, 0), "lamp_tail_core": (1, 0, 0), "lamp_head": (0, 1, 0), "lamp_drl": (0, 0, 1)}
                em.inputs["Color"].default_value = (*rgb.get(name, (0, 0, 0)), 1)

        out[name] = emission(f"{kind}_{name}", setup)
    return out


def render(kind, objects, size, path):
    sc = bpy.context.scene
    w, h = int(round(size[0] * PPM)), int(round(size[1] * PPM))
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.camera.data.ortho_scale = size[0]
    centre = objects[0].location if len(objects) == 1 else (0, 0, 0)
    sc.camera.location = (centre[0], centre[1], 8)
    keep = set(objects)
    for ob in sc.collection.all_objects:
        if ob.type == "MESH":
            ob.hide_render = ob not in keep
    sc.view_settings.view_transform = "Standard" if kind == "albedo" else "Raw"
    sc.cycles.samples = 48 if kind == "albedo" else 24
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return cv2.imread(path, cv2.IMREAD_UNCHANGED)


def bleed(img, steps=6):
    """Extiende el color más allá del borde para que el filtrado no dibuje un halo oscuro."""
    color = img[:, :, :3].copy()
    filled = (img[:, :, 3] > 200).astype(np.uint8)
    for _ in range(steps):
        grown = cv2.dilate(filled, np.ones((3, 3), np.uint8))
        ring = (grown == 1) & (filled == 0)
        color[ring] = cv2.dilate(color * filled[:, :, None], np.ones((3, 3), np.uint8))[ring]
        filled = grown
    out = img.copy()
    out[:, :, :3] = color
    return out


def main():
    os.makedirs(TMP, exist_ok=True)
    car.build()
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 4
    sc.cycles.transparent_max_bounces = 8
    sc.cycles.filter_width = 1.3
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    cam = bpy.data.cameras.new("c")
    cam.type = "ORTHO"
    sc.camera = bpy.data.objects.new("c", cam)
    sc.collection.objects.link(sc.camera)

    meshes = [o for o in sc.collection.all_objects if o.type == "MESH"]
    originals = {m.name: (base_color(m)) for o in meshes for m in o.data.materials}
    body = [o for o in meshes if not o.name.startswith("wheel")]
    layers = {
        "body": (body, BODY, (0, 0)),
        "wheelF": ([bpy.data.objects["wheel_FL"]], WHEEL, (0, 512)),
        "wheelR": ([bpy.data.objects["wheel_RL"]], WHEEL, (176, 512)),
    }
    slots = [(o, i, s.material.name) for o in meshes for i, s in enumerate(o.material_slots)]
    regions = {}
    for kind in ("albedo", "normal", "mask", "light"):
        repl = pass_materials(kind, originals)
        for ob, i, name in slots:
            ob.material_slots[i].material = repl[name]
        atlas = np.zeros((ATLAS[1], ATLAS[0], 4), np.uint8)
        for key, (objects, size, (x, y)) in layers.items():
            img = render(kind, objects, size, f"{TMP}/{kind}_{key}.png")
            h, w = img.shape[:2]
            atlas[y:y + h, x:x + w] = bleed(img)
            regions[key] = {"x": x, "y": y, "w": w, "h": h, "meters": list(size)}
        cv2.imwrite(os.path.join(car.OUT, f"car2d_{kind}.webp"), atlas,
                    [cv2.IMWRITE_WEBP_QUALITY, 101 if kind == "normal" else 95])
    data = {"atlas": list(ATLAS), "layers": regions,
            "wheels": {"front": [car.AXLE_F, car.TRACK_Y], "rear": [car.AXLE_R, car.TRACK_Y + 0.02]}}
    with open(os.path.join(car.ROOT, "src", "data", "cars", "kestrel_sprites.json"), "w") as f:
        json.dump(data, f, indent=1)


if __name__ == "__main__":
    main()
