/** Entorno nocturno para los reflejos: el mismo reparto de luces sirve a las dos versiones. */
import {
  BackSide, BoxGeometry, CanvasTexture, Color, Mesh, MeshBasicMaterial, NoColorSpace, PMREMGenerator, RepeatWrapping, Scene,
  SphereGeometry, type Texture, type WebGLRenderer,
} from 'three';

/** [x, y arriba, z, ancho, alto, color lineal, potencia] */
const PANELS: [number, number, number, number, number, [number, number, number], number][] = [
  // Tiras altas: son las que recorren capó y techo al girar.
  [6, 9, -3, 14, 0.8, [1.0, 0.62, 0.28], 5],
  [-7, 10, 4, 12, 0.6, [0.45, 0.85, 1.0], 4],
  [1, 12, 6, 3, 3, [0.85, 0.9, 1.0], 2.2],
  // Horizonte: farolas, neones y ventanas alrededor.
  [14, 3, 2, 2.5, 1.2, [1.0, 0.55, 0.18], 9],
  [-13, 2.5, -8, 2.0, 1.0, [1.0, 0.55, 0.18], 7],
  [2, 2, -15, 9, 0.8, [0.2, 0.9, 1.0], 4],
  [-9, 2, 12, 7, 0.9, [1.0, 0.16, 0.45], 5],
  [11, 1.5, 11, 5, 0.7, [0.8, 0.85, 1.0], 2],
];
const SKY: [number, number, number] = [0.045, 0.06, 0.1];

export function createEnvironment(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  scene.add(new Mesh(new SphereGeometry(20, 48, 24), new MeshBasicMaterial({ color: new Color(...SKY), side: BackSide })));
  for (const [x, y, z, w, h, color, power] of PANELS) {
    const m = new Mesh(new BoxGeometry(w, h, 0.2), new MeshBasicMaterial({ color: new Color(...color).multiplyScalar(power) }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    scene.add(m);
  }
  const pmrem = new PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.015).texture;
  pmrem.dispose();
  return texture;
}

/** El mismo entorno como panorama plano (acimut, elevación) para los sprites de la versión A. */
export function createPanorama(): CanvasTexture {
  const W = 512, H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const css = (rgb: number[], power: number, alpha = 1) => `rgba(${rgb.map((v) => Math.min(255, Math.round(255 * (v * power) ** (1 / 2.2)))).join(',')},${alpha})`;
  c.fillStyle = css(SKY, 1);
  c.fillRect(0, 0, W, H);
  for (const [x, y, z, w, h, color, power] of PANELS) {
    const r = Math.hypot(x, y, z);
    const azimuth = Math.atan2(-z, x), elevation = Math.asin(y / r);
    const cx = ((azimuth / (2 * Math.PI)) + 0.5) * W, cy = (0.5 - elevation / Math.PI) * H;
    const pw = ((w / r) / (2 * Math.PI)) * W / Math.max(0.3, Math.cos(elevation)), ph = ((h / r) / Math.PI) * H;
    for (const offset of [-W, 0, W]) {
      // Halo suave por capas (Safari no admite ctx.filter).
      for (let i = 4; i >= 0; i--) {
        const grow = i * 2.5;
        c.fillStyle = css(color, power * (i ? 0.12 : 1), i ? 0.28 : 1);
        c.fillRect(cx + offset - pw / 2 - grow, cy - ph / 2 - grow, pw + grow * 2, ph + grow * 2);
      }
    }
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = NoColorSpace;
  t.wrapS = RepeatWrapping;
  return t;
}
