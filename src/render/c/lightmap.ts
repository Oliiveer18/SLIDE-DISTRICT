/** Mapa de luz de la ciudad: cuánta luz de farolas, escaparates y neones llega a cada metro cuadrado del suelo. */
import { DataTexture, LinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType } from 'three';
import type { CityData } from '../../core/city';

export interface LightSource { x: number; y: number; z: number; r: number; g: number; b: number; radius: number }

const hex = (s: string): [number, number, number] => { const n = parseInt(s.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const SCALE = 3;

export function bake(city: CityData, extra: LightSource[]): { texture: DataTexture; box: [number, number, number, number] } {
  const [bx0, by0, bx1, by1] = city.bounds as [number, number, number, number];
  const W = Math.ceil(bx1 - bx0), H = Math.ceil(by1 - by0);
  const occ = new Uint8Array(W * H);
  for (const b of city.buildings) {
    for (let y = Math.floor(b.y0 - by0); y < Math.ceil(b.y1 - by0); y++) for (let x = Math.floor(b.x0 - bx0); x < Math.ceil(b.x1 - bx0); x++) if (x >= 0 && y >= 0 && x < W && y < H) occ[y * W + x] = 1;
  }
  const acc = new Float32Array(W * H * 3);
  const sources: LightSource[] = extra.slice();
  for (const l of city.lamps) { const [r, g, b] = hex(l.color); sources.push({ x: l.x, y: l.y, z: l.z, r: r * l.power, g: g * l.power, b: b * l.power, radius: 30 }); }
  for (const s of sources) {
    const R = Math.ceil(s.radius);
    const cx = s.x - bx0, cy = s.y - by0;
    for (let ty = Math.max(0, Math.floor(cy - R)); ty < Math.min(H, Math.ceil(cy + R)); ty++) {
      for (let tx = Math.max(0, Math.floor(cx - R)); tx < Math.min(W, Math.ceil(cx + R)); tx++) {
        const px = tx + 0.5, py = ty + 0.5;
        const dx = px - cx, dy = py - cy, d2 = dx * dx + dy * dy;
        if (d2 > s.radius * s.radius) continue;
        // Visibilidad: avanza de metro en metro; un edificio por medio tapa la luz.
        const dist = Math.sqrt(d2);
        const steps = Math.floor(dist);
        let blocked = false;
        for (let k = 1; k < steps && !blocked; k++) {
          const ix = Math.floor(cx + (dx * k) / dist), iy = Math.floor(cy + (dy * k) / dist);
          if (ix >= 0 && iy >= 0 && ix < W && iy < H && occ[iy * W + ix]) blocked = true;
        }
        if (blocked) continue;
        const z = Math.max(s.z, 0.5);
        const fall = (z * z) / Math.pow(z * z + d2, 1.5) * z; // ley del coseno
        const edge = 1 - Math.pow(dist / s.radius, 3);
        const w = fall * Math.max(0, edge);
        const i = (ty * W + tx) * 3;
        acc[i]! += s.r * w; acc[i + 1]! += s.g * w; acc[i + 2]! += s.b * w;
      }
    }
  }
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    for (let k = 0; k < 3; k++) data[i * 4 + k] = Math.round(Math.sqrt(Math.min(1, acc[i * 3 + k]! / SCALE)) * 255);
    data[i * 4 + 3] = 255;
  }
  const texture = new DataTexture(data, W, H, RGBAFormat, UnsignedByteType);
  texture.colorSpace = NoColorSpace;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, box: [bx0, by0, W, H] };
}
