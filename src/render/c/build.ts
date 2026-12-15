/** Construye la geometría de la ciudad (calles, aceras, edificios, mobiliario) en mallas por zonas. */
import { BufferAttribute, BufferGeometry, Mesh, type ShaderMaterial } from 'three';
import { type Building, type CityData, type Rect, rng } from '../../core/city';
import { KIND } from './shader';
import { signUv } from './signs';
import type { LightSource } from './lightmap';

type V3 = [number, number, number];
type Info = [number, number, number, number];

class Soup {
  p: number[] = []; n: number[] = []; c: number[] = []; uv: number[] = []; info: number[] = []; i: number[] = [];

  /** Cuatro esquinas (x, y del juego, z = altura) en sentido antihorario visto desde la normal. */
  quad(a: V3, b: V3, c: V3, d: V3, nrm: V3, col: V3, uv: [number, number, number, number], info: Info): void {
    const base = this.p.length / 3;
    for (const [v, u, w] of [[a, uv[0], uv[1]], [b, uv[2], uv[1]], [c, uv[2], uv[3]], [d, uv[0], uv[3]]] as [V3, number, number][]) {
      this.p.push(v[0], v[2], -v[1]);
      this.n.push(nrm[0], nrm[2], -nrm[1]);
      this.c.push(col[0], col[1], col[2]);
      this.uv.push(u, w);
      this.info.push(info[0], info[1], info[2], info[3]);
    }
    // Orientación de los triángulos según la normal pedida (en coordenadas de Three).
    const e1: V3 = [b[0] - a[0], b[2] - a[2], -(b[1] - a[1])], e2: V3 = [c[0] - a[0], c[2] - a[2], -(c[1] - a[1])];
    const cr: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const flip = cr[0] * nrm[0] + cr[1] * nrm[2] + cr[2] * -nrm[1] < 0;
    if (!flip) this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else this.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  /** Suelo horizontal (cara hacia arriba) en [x0,x1]×[y0,y1] a altura z. */
  flat(r: Rect, z: number, col: V3, info: Info, uvScale = 1): void {
    this.quad([r.x0, r.y0, z], [r.x1, r.y0, z], [r.x1, r.y1, z], [r.x0, r.y1, z], [0, 0, 1], col, [r.x0 * uvScale, r.y0 * uvScale, r.x1 * uvScale, r.y1 * uvScale], info);
  }

  /** Caja con paredes laterales y tapa. */
  box(cx: number, cy: number, w: number, d: number, z0: number, z1: number, col: V3, info: Info, rot = 0): void {
    const c = Math.cos(rot), s = Math.sin(rot);
    const pt = (lx: number, ly: number, z: number): V3 => [cx + lx * c - ly * s, cy + lx * s + ly * c, z];
    const hw = w / 2, hd = d / 2;
    const corners: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    for (let k = 0; k < 4; k++) {
      const [ax, ay] = corners[k]!, [bx, by] = corners[(k + 1) % 4]!;
      const nx = by - ay, ny = -(bx - ax), l = Math.hypot(nx, ny);
      const nrm: V3 = [(nx * c - ny * s) / l, (nx * s + ny * c) / l, 0];
      this.quad(pt(ax, ay, z0), pt(bx, by, z0), pt(bx, by, z1), pt(ax, ay, z1), nrm, col, [0, z0, l, z1], info);
    }
    this.quad(pt(-hw, -hd, z1), pt(hw, -hd, z1), pt(hw, hd, z1), pt(-hw, hd, z1), [0, 0, 1], col, [0, 0, w, d], info);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('info', new BufferAttribute(new Float32Array(this.info), 4));
    g.setIndex(new BufferAttribute(this.p.length / 3 > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.computeBoundingSphere();
    return g;
  }
}

const CHUNK = 110;
const SW = 3.4;
const CURB = 0.16;
const info = (kind: number, seed = 0, a = 0, b = 0): Info => [kind, seed, a, b];

export interface SignalHead { x: number; y: number; z: number; nx: number; ny: number; it: number; axis: 'x' | 'y' }
export interface Built { meshes: Mesh[]; sources: LightSource[]; heads: SignalHead[] }

export function buildCity(city: CityData, material: ShaderMaterial): Built {
  const soups = new Map<string, Soup>();
  const at = (x: number, y: number): Soup => {
    const key = `${Math.floor(x / CHUNK)}:${Math.floor(y / CHUNK)}`;
    let s = soups.get(key);
    if (!s) { s = new Soup(); soups.set(key, s); }
    return s;
  };
  const rnd = rng(city.seed ^ 0x9e3779b9);
  const sources: LightSource[] = [];
  const heads: SignalHead[] = [];
  const col = (r: number, g: number, b: number): V3 => [r, g, b];

  // --- Calzada, aceras y marcas viales ---
  const ASPHALT = col(0.056, 0.058, 0.068);
  const PAINT = col(0.78, 0.78, 0.74), YELLOW = col(0.8, 0.6, 0.08);
  for (const r of city.roads) {
    const half = r.width / 2 - SW;
    const rect = r.axis === 'y' ? { x0: r.at - half, x1: r.at + half, y0: r.from, y1: r.to } : { x0: r.from, x1: r.to, y0: r.at - half, y1: r.at + half };
    // Se corta en trozos para que cada zona de la ciudad se descarte por separado.
    for (let t = r.from; t < r.to; t += CHUNK) {
      const t1 = Math.min(r.to, t + CHUNK);
      const piece = r.axis === 'y' ? { ...rect, y0: t, y1: t1 } : { ...rect, x0: t, x1: t1 };
      at((piece.x0 + piece.x1) / 2, (piece.y0 + piece.y1) / 2).flat(piece, 0, ASPHALT, info(KIND.asphalt), 1);
    }
  }
  const paint = (axis: 'x' | 'y', c: number, p0: number, p1: number, t0: number, t1: number, color: V3, kind: number = KIND.paint) => {
    // p0..p1: desplazamiento perpendicular respecto al eje de la calle; t0..t1: tramo a lo largo.
    const rect = axis === 'y' ? { x0: c + p0, x1: c + p1, y0: t0, y1: t1 } : { x0: t0, x1: t1, y0: c + p0, y1: c + p1 };
    at((rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2).flat(rect, 0.012, color, info(kind), 1);
  };
  for (const r of city.roads) {
    const A = r.width / 2 - SW;
    const cross = city.roads.filter((o) => o.axis !== r.axis);
    // Tramos libres de cruces.
    const gaps = cross.map((o) => [o.at - (o.width / 2 - SW), o.at + (o.width / 2 - SW)] as [number, number]).sort((a, b) => a[0] - b[0]);
    const spans: [number, number][] = [];
    let cur = r.from;
    for (const g of gaps) { if (g[0] > cur) spans.push([cur, g[0]]); cur = g[1]; }
    if (cur < r.to) spans.push([cur, r.to]);
    for (const [s0, s1] of spans) {
      // Líneas de borde continuas.
      paint(r.axis, r.at, -A + 0.25, -A + 0.4, s0, s1, PAINT);
      paint(r.axis, r.at, A - 0.4, A - 0.25, s0, s1, PAINT);
      if (r.kind === 'avenue') {
        paint(r.axis, r.at, -0.3, -0.15, s0, s1, YELLOW, KIND.paintYellow);
        paint(r.axis, r.at, 0.15, 0.3, s0, s1, YELLOW, KIND.paintYellow);
        for (const k of [-1, 1]) for (let t = s0 + 2; t + 3 < s1; t += 8) paint(r.axis, r.at, k * (A / 2) - 0.08, k * (A / 2) + 0.08, t, t + 3, PAINT);
      } else {
        for (let t = s0 + 2; t + 3 < s1; t += 8) paint(r.axis, r.at, -0.08, 0.08, t, t + 3.5, PAINT);
      }
    }
    // Pasos de cebra y líneas de detención a ambos lados de cada cruce.
    for (const g of gaps) for (const side of [-1, 1]) {
      const edge = side < 0 ? g[0] : g[1];
      const zebra = edge + side * 2.4;
      for (let k = -A + 0.8; k + 0.55 < A - 0.5; k += 1.15) paint(r.axis, r.at, k, k + 0.55, zebra - 1.5, zebra + 1.5, PAINT);
      const stop = edge + side * 5.0;
      // Se circula por la izquierda: el carril de entrada está a la izquierda del sentido de marcha.
      const travel = -side; // sentido de marcha al acercarse al cruce
      const leftSign = r.axis === 'x' ? travel : -travel;
      const lo = leftSign > 0 ? 0.35 : -A + 0.45, hi = leftSign > 0 ? A - 0.45 : -0.35;
      paint(r.axis, r.at, lo, hi, stop - 0.2, stop + 0.2, PAINT);
    }
  }
  // Manzanas: acera elevada, bordillo y baldosa podotáctil.
  for (const b of city.blocks) {
    const s = at((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
    s.flat(b, CURB, col(0.19, 0.185, 0.18), info(KIND.sidewalk), 1);
    s.quad([b.x0, b.y0, 0], [b.x1, b.y0, 0], [b.x1, b.y0, CURB], [b.x0, b.y0, CURB], [0, -1, 0], col(0.2, 0.2, 0.2), [0, 0, b.x1 - b.x0, CURB], info(KIND.curb));
    s.quad([b.x1, b.y0, 0], [b.x1, b.y1, 0], [b.x1, b.y1, CURB], [b.x1, b.y0, CURB], [1, 0, 0], col(0.2, 0.2, 0.2), [0, 0, b.y1 - b.y0, CURB], info(KIND.curb));
    s.quad([b.x1, b.y1, 0], [b.x0, b.y1, 0], [b.x0, b.y1, CURB], [b.x1, b.y1, CURB], [0, 1, 0], col(0.2, 0.2, 0.2), [0, 0, b.x1 - b.x0, CURB], info(KIND.curb));
    s.quad([b.x0, b.y1, 0], [b.x0, b.y0, 0], [b.x0, b.y0, CURB], [b.x0, b.y1, CURB], [-1, 0, 0], col(0.2, 0.2, 0.2), [0, 0, b.y1 - b.y0, CURB], info(KIND.curb));
    const Y = col(0.62, 0.5, 0.06), inset = 5;
    const tac = (x0: number, y0: number, x1: number, y1: number) => s.flat({ x0, y0, x1, y1 }, CURB + 0.004, Y, info(KIND.tactile), 1);
    tac(b.x0 + inset, b.y0 + 0.1, b.x1 - inset, b.y0 + 0.7); tac(b.x0 + inset, b.y1 - 0.7, b.x1 - inset, b.y1 - 0.1);
    tac(b.x0 + 0.1, b.y0 + inset, b.x0 + 0.7, b.y1 - inset); tac(b.x1 - 0.7, b.y0 + inset, b.x1 - 0.1, b.y1 - inset);
  }

  // --- Edificios ---
  const wallPalette: V3[] = [col(0.3, 0.3, 0.31), col(0.34, 0.3, 0.25), col(0.26, 0.15, 0.12), col(0.22, 0.27, 0.31), col(0.38, 0.38, 0.35), col(0.14, 0.14, 0.16), col(0.28, 0.25, 0.22)];
  const ROOF = col(0.12, 0.12, 0.13), METAL = col(0.17, 0.18, 0.2);
  const walls = (s: Soup, b: Rect, z0: number, z1: number, color: V3, seed: number, type: number, shop: number, frontSide: number, total: number) => {
    const sides: [V3, V3, V3, V3, V3, number, number][] = [
      [[b.x1, b.y0, z0], [b.x1, b.y1, z0], [b.x1, b.y1, z1], [b.x1, b.y0, z1], [1, 0, 0], b.y1 - b.y0, 0],
      [[b.x1, b.y1, z0], [b.x0, b.y1, z0], [b.x0, b.y1, z1], [b.x1, b.y1, z1], [0, 1, 0], b.x1 - b.x0, 1],
      [[b.x0, b.y1, z0], [b.x0, b.y0, z0], [b.x0, b.y0, z1], [b.x0, b.y1, z1], [-1, 0, 0], b.y1 - b.y0, 2],
      [[b.x0, b.y0, z0], [b.x1, b.y0, z0], [b.x1, b.y0, z1], [b.x0, b.y0, z1], [0, -1, 0], b.x1 - b.x0, 3],
    ];
    for (const [a, bb, c, d, n, len, k] of sides) {
      const off = seed * 17 + k * 5;
      s.quad(a, bb, c, d, n, color, [off, z0 - 0.16, off + len, z1 - 0.16], info(KIND.facade, seed, type * 2 + (k === frontSide ? shop : 0), total));
    }
  };
  const signsOn = (b: Building, s: Soup, seed: number): void => {
    const len = b.front % 2 === 0 ? b.y1 - b.y0 : b.x1 - b.x0;
    if (len < 9) return;
    const wallAt = (u: number, z: number, out: number): V3 => {
      switch (b.front) {
        case 0: return [b.x1 + out, b.y0 + u, z];
        case 1: return [b.x0 + (b.x1 - b.x0) - u, b.y1 + out, z];
        case 2: return [b.x0 - out, b.y1 - u, z];
        default: return [b.x0 + u, b.y0 - out, z];
      }
    };
    const nrm: V3 = b.front === 0 ? [1, 0, 0] : b.front === 1 ? [0, 1, 0] : b.front === 2 ? [-1, 0, 0] : [0, -1, 0];
    const color: V3 = [1, 1, 1];
    // Rótulo horizontal sobre el escaparate.
    const hi = Math.floor(seed * 8) % 8, w = Math.min(8.5, len * 0.7), u0 = (len - w) / 2;
    const uvH = signUv(false, hi);
    // En la cara 1 y 2 el recorrido u va en sentido contrario al de las coordenadas: la geometría ya lo refleja con wallAt.
    s.quad(wallAt(u0, 4.5, 0.06), wallAt(u0 + w, 4.5, 0.06), wallAt(u0 + w, 5.9, 0.06), wallAt(u0, 5.9, 0.06), nrm, color, [uvH[0], uvH[1], uvH[2], uvH[3]], info(KIND.sign, seed, 0.5, 1));
    // Rótulo vertical en bandera, a un lado del frente.
    const vi = Math.floor(seed * 16 * 1.7) % 16, uvV = signUv(true, vi);
    const ub = Math.min(len - 1.2, 1.4 + ((seed * 1000) % 1) * (len - 3));
    const top = Math.min(b.height - 0.6, 10.4), bot = top - 5.2;
    if (bot > 4) {
      const side: V3 = b.front % 2 === 0 ? [0, 1, 0] : [1, 0, 0];
      const p = (du: number, z: number, out: number): V3 => { const q = wallAt(ub + du, z, out); return q; };
      void side;
      const o0 = 0.15, o1 = 1.25;
      // Dos caras (a cada lado): el plano es perpendicular a la pared.
      const faceA: V3 = b.front % 2 === 0 ? [0, 1, 0] : [1, 0, 0];
      const faceB: V3 = [-faceA[0], -faceA[1], 0];
      const q = (out: number, z: number): V3 => p(0, z, out);
      const w0 = 0.0;
      const A = (out: number, z: number): V3 => q(out, z), shift = (v: V3, k: number): V3 => [v[0] + faceA[0] * k, v[1] + faceA[1] * k, v[2]];
      void w0;
      s.quad(shift(A(o0, bot), 0.05), shift(A(o1, bot), 0.05), shift(A(o1, top), 0.05), shift(A(o0, top), 0.05), faceA, color, uvV, info(KIND.sign, seed, 0.8, 1));
      s.quad(shift(A(o1, bot), -0.05), shift(A(o0, bot), -0.05), shift(A(o0, top), -0.05), shift(A(o1, top), -0.05), faceB, color, [uvV[0], uvV[1], uvV[2], uvV[3]], info(KIND.sign, seed, 0.8, 1));
      const m = wallAt(ub, 3, 1.0);
      sources.push({ x: m[0], y: m[1], z: 5, r: 0.9, g: 0.35 + seed * 0.5, b: 0.8 - seed * 0.4, radius: 11 });
    }
    const m = wallAt(len / 2, 2.2, 1.2);
    sources.push({ x: m[0], y: m[1], z: 3, r: 0.5, g: 0.33, b: 0.18, radius: 11 });
  };
  for (const b of city.buildings) {
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const s = at(cx, cy);
    const wall = wallPalette[Math.floor(b.seed * 97) % wallPalette.length]!;
    const type = b.kind === 'tower' ? (b.seed > 0.35 ? 2 : 1) : b.kind === 'mid' ? (b.seed > 0.5 ? 1 : 0) : b.kind === 'shop' ? (b.seed > 0.5 ? 1 : 0) : 0;
    const shop = (b.kind === 'shop' || (b.kind === 'mid' && b.seed > 0.55)) && !b.edge ? 1 : 0;
    let top = b.height;
    const stepped = b.kind === 'tower' && b.seed > 0.4;
    if (stepped) top = b.height * 0.76;
    walls(s, b, CURB, top, wall, b.seed, type, shop, b.front, b.height);
    s.flat(b, top, ROOF, info(KIND.roof), 1);
    let roofZ = top;
    if (stepped) {
      const inx = (b.x1 - b.x0) * (0.14 + b.seed * 0.1), iny = (b.y1 - b.y0) * (0.14 + b.seed * 0.1);
      const up = { x0: b.x0 + inx, x1: b.x1 - inx, y0: b.y0 + iny, y1: b.y1 - iny };
      walls(s, up, top, b.height, wall, b.seed, type, 0, 9, b.height);
      s.flat(up, b.height, ROOF, info(KIND.roof), 1);
      roofZ = b.height;
    }
    // Azotea: equipos y antena con luz de aviso.
    const w = b.x1 - b.x0, d = b.y1 - b.y0;
    const props = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < props; k++) {
      const pw = 1 + rnd() * 2.4, pd = 1 + rnd() * 2.4;
      s.box(b.x0 + 2 + rnd() * Math.max(0.1, w - 4), b.y0 + 2 + rnd() * Math.max(0.1, d - 4), pw, pd, roofZ, roofZ + 0.8 + rnd() * 1.6, METAL, info(KIND.metal));
    }
    if (b.kind === 'tower' || (b.kind === 'mid' && b.seed > 0.7)) {
      const mx = cx + (rnd() - 0.5) * w * 0.3, my = cy + (rnd() - 0.5) * d * 0.3, mh = 6 + rnd() * 9;
      s.box(mx, my, 0.18, 0.18, roofZ, roofZ + mh, METAL, info(KIND.metal));
      s.box(mx, my, 0.5, 0.5, roofZ + mh, roofZ + mh + 0.5, col(1, 0.08, 0.06), info(KIND.glow, 0, 3.2));
    }
    if (shop) signsOn(b, s, b.seed);
  }

  // --- Mobiliario urbano ---
  const POLE = col(0.17, 0.18, 0.2);
  for (const p of city.posts) {
    const s = at(p.x, p.y);
    if (p.kind === 'lamp') {
      s.box(p.x, p.y, 0.2, 0.2, CURB, 8.6, POLE, info(KIND.metal));
      if (p.tx !== undefined && p.ty !== undefined) {
        const mx = (p.x + p.tx) / 2, my = (p.y + p.ty) / 2, ang = Math.atan2(p.ty - p.y, p.tx - p.x), l = Math.hypot(p.tx - p.x, p.ty - p.y);
        s.box(mx, my, l, 0.12, 8.5, 8.65, POLE, info(KIND.metal), ang);
        s.box(p.tx, p.ty, 0.9, 0.35, 8.38, 8.5, col(1, 0.82, 0.55), info(KIND.glow, 0, 3.0), ang);
      }
    } else if (p.kind === 'pole') {
      s.box(p.x, p.y, 0.28, 0.28, CURB, 10.5, col(0.2, 0.17, 0.14), info(KIND.metal));
      s.box(p.x, p.y, 2.2, 0.1, 9.4, 9.55, POLE, info(KIND.metal));
      s.box(p.x, p.y, 1.5, 0.1, 8.7, 8.85, POLE, info(KIND.metal));
      if (rnd() < 0.5) s.box(p.x + 0.35, p.y, 0.5, 0.45, 6.2, 7.2, col(0.3, 0.32, 0.3), info(KIND.metal));
    } else if (p.kind === 'signal') {
      s.box(p.x, p.y, 0.16, 0.16, CURB, 5.4, POLE, info(KIND.metal));
      let bi = 0;
      city.intersections.forEach((c, k) => { if (Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(city.intersections[bi]!.x - p.x, city.intersections[bi]!.y - p.y)) bi = k; });
      const it = city.intersections[bi]!;
      const sx = p.x >= it.x ? 1 : -1, sy = p.y >= it.y ? 1 : -1;
      for (const axis of ['x', 'y'] as const) {
        // Cada cabeza mira a quien se acerca por su eje; el brazo la saca sobre la calzada.
        const nx = axis === 'x' ? sx : 0, ny = axis === 'y' ? sy : 0;
        const hx = p.x - nx * 1.9, hy = p.y - ny * 1.9, z = axis === 'x' ? 5.15 : 4.4;
        const ang = axis === 'x' ? 0 : Math.PI / 2;
        s.box(p.x - nx * 0.95, p.y - ny * 0.95, 1.9, 0.1, z + 0.35, z + 0.47, POLE, info(KIND.metal), ang);
        s.box(hx, hy, axis === 'x' ? 0.34 : 0.95, axis === 'x' ? 0.95 : 0.34, z - 0.5, z + 0.45, col(0.05, 0.05, 0.06), info(KIND.metal));
        heads.push({ x: hx + nx * 0.18, y: hy + ny * 0.18, z, nx, ny, it: bi, axis });
      }
    } else {
      const ang = p.angle ?? 0;
      const vc: V3[] = [col(0.9, 0.9, 0.95), col(0.9, 0.12, 0.12), col(0.1, 0.45, 0.9)];
      s.box(p.x, p.y, 0.8, 1.0, CURB, CURB + 1.95, col(0.75, 0.76, 0.8), info(KIND.metal), ang);
      s.box(p.x + Math.cos(ang) * 0.43, p.y + Math.sin(ang) * 0.43, 0.04, 0.8, CURB + 0.2, CURB + 1.7, vc[Math.floor(rnd() * 3)]!, info(KIND.glow, 0, 1.8), ang);
      sources.push({ x: p.x + Math.cos(ang) * 1.2, y: p.y + Math.sin(ang) * 1.2, z: 1.2, r: 0.55, g: 0.65, b: 0.9, radius: 6 });
    }
  }

  // --- Parcelas especiales ---
  const trees = (s: Soup, r: Rect, n: number) => {
    for (let k = 0; k < n; k++) {
      const x = r.x0 + 2.5 + rnd() * (r.x1 - r.x0 - 5), y = r.y0 + 2.5 + rnd() * (r.y1 - r.y0 - 5), h = 3 + rnd() * 2.5, rad = 1.8 + rnd() * 1.4;
      s.box(x, y, 0.3, 0.3, CURB, CURB + h * 0.6, col(0.16, 0.11, 0.08), info(KIND.metal));
      const g = col(0.07 + rnd() * 0.05, 0.17 + rnd() * 0.1, 0.07);
      // Copa: dos pirámides hexagonales opuestas.
      const ring: [number, number][] = Array.from({ length: 6 }, (_, i) => [x + Math.cos((i * Math.PI) / 3) * rad, y + Math.sin((i * Math.PI) / 3) * rad]);
      const mid = CURB + h * 0.62, topZ = CURB + h + rad * 0.6, botZ = CURB + h * 0.4;
      for (let i = 0; i < 6; i++) {
        const a = ring[i]!, b = ring[(i + 1) % 6]!;
        const nx = (a[0] + b[0]) / 2 - x, ny = (a[1] + b[1]) / 2 - y;
        s.quad([a[0], a[1], mid], [b[0], b[1], mid], [x, y, topZ], [x, y, topZ], [nx, ny, 0.8], g, [a[0], a[1], b[0], b[1]], info(KIND.foliage));
        s.quad([b[0], b[1], mid], [a[0], a[1], mid], [x, y, botZ], [x, y, botZ], [nx, ny, -0.8], g, [a[0], a[1], b[0], b[1]], info(KIND.foliage));
      }
    }
  };
  for (const f of city.features) {
    const s = at((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2);
    const cxF = (f.x0 + f.x1) / 2, cyF = (f.y0 + f.y1) / 2;
    if (f.kind === 'park') {
      s.flat(f, CURB + 0.02, col(0.05, 0.11, 0.05), info(KIND.grass), 1);
      trees(s, f, 9);
    } else if (f.kind === 'parking') {
      s.flat(f, CURB + 0.01, col(0.045, 0.047, 0.055), info(KIND.asphalt), 1);
      const colors: V3[] = [col(0.7, 0.7, 0.72), col(0.05, 0.05, 0.06), col(0.55, 0.05, 0.06), col(0.1, 0.2, 0.45), col(0.65, 0.6, 0.5)];
      for (let x = f.x0 + 4; x + 3 < f.x1; x += 3.1) for (const row of [0, 1]) {
        const y0 = row === 0 ? f.y0 + 3 : f.y1 - 8.5;
        if (y0 + 5.5 > f.y1) continue;
        s.flat({ x0: x, x1: x + 0.12, y0, y1: y0 + 5.5 }, CURB + 0.02, col(0.7, 0.7, 0.66), info(KIND.paint), 1);
        if (rnd() < 0.55) {
          const c = colors[Math.floor(rnd() * colors.length)]!;
          s.box(x + 1.55, y0 + 2.8, 1.7, 4.2, CURB + 0.22, CURB + 0.85, c, info(KIND.metal));
          s.box(x + 1.55, y0 + 2.6, 1.5, 2.3, CURB + 0.85, CURB + 1.3, c, info(KIND.metal));
        }
      }
    } else {
      // Santuario: suelo de gravilla, camino, torii y pabellón con tejado.
      s.flat(f, CURB + 0.02, col(0.16, 0.15, 0.14), info(KIND.sidewalk), 1);
      trees(s, { x0: f.x0, x1: f.x1, y0: f.y0, y1: f.y0 + (f.y1 - f.y0) * 0.35 }, 4);
      const red = col(0.55, 0.05, 0.04);
      const gx = cxF, gy = f.y1 - 3;
      s.box(gx - 2.1, gy, 0.5, 0.5, CURB, CURB + 4.4, red, info(KIND.metal));
      s.box(gx + 2.1, gy, 0.5, 0.5, CURB, CURB + 4.4, red, info(KIND.metal));
      s.box(gx, gy, 6.4, 0.5, CURB + 4.0, CURB + 4.5, col(0.08, 0.08, 0.09), info(KIND.metal));
      s.box(gx, gy, 5.4, 0.4, CURB + 3.3, CURB + 3.65, red, info(KIND.metal));
      s.flat({ x0: gx - 1.2, x1: gx + 1.2, y0: f.y0 + 8, y1: gy }, CURB + 0.03, col(0.25, 0.24, 0.22), info(KIND.sidewalk), 1);
      s.box(cxF, f.y0 + 6, 8, 5.5, CURB, CURB + 3.4, col(0.14, 0.1, 0.07), info(KIND.metal));
      s.box(cxF, f.y0 + 6, 10.5, 7.5, CURB + 3.4, CURB + 4.1, col(0.07, 0.07, 0.08), info(KIND.metal));
      s.box(cxF, f.y0 + 6, 7, 5, CURB + 4.1, CURB + 4.9, col(0.07, 0.07, 0.08), info(KIND.metal));
      for (const lx of [-2.4, 2.4]) {
        s.box(gx + lx * 1.4, gy - 6, 0.6, 0.6, CURB, CURB + 1.4, col(0.3, 0.3, 0.3), info(KIND.metal));
        s.box(gx + lx * 1.4, gy - 6, 0.7, 0.7, CURB + 1.4, CURB + 2.0, col(1, 0.8, 0.5), info(KIND.glow, 0, 2.4));
        sources.push({ x: gx + lx * 1.4, y: gy - 6, z: 1.8, r: 1, g: 0.62, b: 0.3, radius: 9 });
      }
    }
  }

  const meshes: Mesh[] = [];
  for (const s of soups.values()) {
    const m = new Mesh(s.geometry(), material);
    m.matrixAutoUpdate = false;
    meshes.push(m);
  }
  return { meshes, sources, heads };
}
