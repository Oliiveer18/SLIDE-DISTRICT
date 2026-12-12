/** Texturas pequeñas generadas al arrancar (sombras, haces de luz). */
import { CanvasTexture } from 'three';

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): CanvasTexture {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  return new CanvasTexture(el);
}

export const carShadow = (): CanvasTexture => canvas(256, 128, (c) => {
  c.filter = 'none';
  // Desenfoque por capas: ctx.filter no existe en Safari.
  for (let i = 0; i < 14; i++) {
    const g = i * 2.2;
    c.fillStyle = 'rgba(0,0,0,0.11)';
    c.beginPath();
    c.roundRect(10 + g, 8 + g, 236 - g * 2, 112 - g * 2, 34);
    c.fill();
  }
});

/** Haz de faro: parte del borde izquierdo y se abre hacia la derecha. */
export const beam = (): CanvasTexture => canvas(256, 160, (c) => {
  const img = c.createImageData(256, 160);
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < 256; x++) {
      const t = x / 255;
      const spread = 0.16 + t * 0.55;
      const v = (y / 159) * 2 - 1;
      const lobe = Math.exp(-(((Math.abs(v) - 0.22 - t * 0.12) / spread) ** 2) * 2.2) + 0.4 * Math.exp(-((v / spread) ** 2) * 2);
      const fall = Math.min(1, t * 9) * (1 - t) ** 1.5;
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.min(255, lobe * fall * 300 * Math.max(0, 1 - Math.abs(v) ** 4));
    }
  }
  c.putImageData(img, 0, 0);
});

export const glow = (): CanvasTexture => canvas(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
});
