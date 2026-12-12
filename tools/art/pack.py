"""
Posprocesado: empaqueta la capa elevada en un atlas (solo las zonas con contenido) y genera
la textura de humo. Uso: python3 tools/art/pack.py
"""
import json
import os

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, "public", "assets")
TILE, PAD = 128, 2


def pack_overhead(src="/tmp/harbor/over.png"):
    img = cv2.imread(src, cv2.IMREAD_UNCHANGED)
    h, w = img.shape[:2]
    cells = []
    for y in range(0, h, TILE):
        for x in range(0, w, TILE):
            if img[y:y + TILE, x:x + TILE, 3].max() > 8:
                cells.append((x, y))
    step = TILE + PAD * 2
    cols = 2048 // step
    rows = (len(cells) + cols - 1) // cols
    atlas = np.zeros((rows * step, cols * step, 4), np.uint8)
    padded = cv2.copyMakeBorder(img, PAD, PAD + TILE, PAD, PAD + TILE, cv2.BORDER_CONSTANT, value=(0, 0, 0, 0))
    tiles = []
    for i, (x, y) in enumerate(cells):
        ax, ay = (i % cols) * step, (i // cols) * step
        atlas[ay:ay + step, ax:ax + step] = padded[y:y + step, x:x + step]
        tiles.append([x, y, ax + PAD, ay + PAD])
    cv2.imwrite(os.path.join(ASSETS, "harbor_over.webp"), atlas, [cv2.IMWRITE_WEBP_QUALITY, 88])
    with open(os.path.join(ROOT, "src", "data", "tracks", "harbor_over.json"), "w") as f:
        json.dump({"source": [w, h], "atlas": [atlas.shape[1], atlas.shape[0]], "tile": TILE, "tiles": tiles},
                  f, separators=(",", ":"))
    print("capa elevada:", len(tiles), "celdas, atlas", atlas.shape[1], "x", atlas.shape[0])


def smoke():
    size = 256
    rng = np.random.default_rng(3)
    atlas = np.zeros((size * 2, size * 2), np.float32)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size * 2 - 1
    for v in range(4):
        fbm = np.zeros((size, size), np.float32)
        for octave, amp in ((5, .5), (10, .27), (20, .15), (40, .08)):
            fbm += cv2.resize(rng.random((octave, octave)).astype(np.float32), (size, size),
                              interpolation=cv2.INTER_CUBIC) * amp
        warp = cv2.resize(rng.random((6, 6)).astype(np.float32), (size, size), interpolation=cv2.INTER_CUBIC)
        r = np.sqrt(xx * xx + yy * yy) + (warp - .5) * .55 + (fbm - .5) * .7
        fall = np.clip((0.92 - r) / 0.62, 0, 1)
        edge = np.clip((1 - np.sqrt(xx * xx + yy * yy)) / 0.15, 0, 1)
        a = np.clip(fall * (0.35 + fbm * 1.15), 0, 1) * edge
        atlas[(v // 2) * size:(v // 2 + 1) * size, (v % 2) * size:(v % 2 + 1) * size] = a
    a8 = (atlas * 255).astype(np.uint8)
    cv2.imwrite(os.path.join(ASSETS, "smoke.webp"), cv2.merge([a8, a8, a8]), [cv2.IMWRITE_WEBP_QUALITY, 90])


if __name__ == "__main__":
    smoke()
    if os.path.exists("/tmp/harbor/over.png"):
        pack_overhead()
