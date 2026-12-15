/**
 * Distrito de la ciudad: calles en cuadrícula, manzanas partidas en parcelas, edificios, farolas y semáforos.
 * Todo sale de una semilla (mismo mapa siempre). Sin DOM ni renderer: se prueba en Node.
 * Ejes del juego: x a la derecha, y hacia arriba (en Three la y del juego es -z).
 */
import { Track, type Lamp, type Segment, type TrackData } from './track';

export type BuildingKind = 'tower' | 'mid' | 'shop' | 'house';
export type LotFeature = 'park' | 'parking' | 'shrine';

export interface Rect { x0: number; y0: number; x1: number; y1: number }

export interface Building extends Rect {
  kind: BuildingKind;
  height: number;
  seed: number; // 0..1, decide fachada, ventanas encendidas y rótulos
  /** Lado que da a la calle más cercana: 0 = +x, 1 = +y, 2 = −x, 3 = −y. */
  front: 0 | 1 | 2 | 3;
  /** Edificio del anillo exterior: solo se ve de fondo. */
  edge: boolean;
}

export interface Road { axis: 'x' | 'y'; at: number; width: number; kind: 'avenue' | 'street'; from: number; to: number }
export interface Intersection { x: number; y: number; wx: number; wy: number; phase: number }
export interface Post { x: number; y: number; kind: 'lamp' | 'signal' | 'pole' | 'vending'; /** Punta del brazo de la farola o dirección (vending/signal) en radianes. */ tx?: number; ty?: number; angle?: number }

export interface CityData {
  seed: number;
  bounds: number[];
  roads: Road[];
  intersections: Intersection[];
  blocks: Rect[]; // suelo de las manzanas, ya con acera (se dibuja elevado)
  buildings: Building[];
  features: (Rect & { kind: LotFeature })[];
  posts: Post[];
  lamps: Lamp[];
  sidewalk: number;
}

const SIDEWALK = 3.4;

/** Generador pseudoaleatorio determinista. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BLOCK_W = [58, 70, 52, 66, 56];
const BLOCK_H = [52, 64, 56, 60];
const ROAD_X = [16, 16, 24, 16, 16, 16]; // anchos de las calles verticales (la 2 es la gran travesía)
const ROAD_Y = [16, 16, 28, 16, 16]; // y de las horizontales (la 2 es la avenida)
const RING = 46; // grosor del anillo exterior

export function generateCity(seed = 20261215): CityData {
  const rnd = rng(seed);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;

  // Líneas centrales de las calles, centradas en el origen.
  const lineX: number[] = [], lineY: number[] = [];
  let acc = 0;
  for (let i = 0; i < ROAD_X.length; i++) { lineX.push(acc); acc += (BLOCK_W[i] ?? 0) + ((ROAD_X[i]! + (ROAD_X[i + 1] ?? 0)) / 2); }
  acc = 0;
  for (let j = 0; j < ROAD_Y.length; j++) { lineY.push(acc); acc += (BLOCK_H[j] ?? 0) + ((ROAD_Y[j]! + (ROAD_Y[j + 1] ?? 0)) / 2); }
  const cx = (lineX[0]! + lineX[lineX.length - 1]!) / 2, cy = (lineY[0]! + lineY[lineY.length - 1]!) / 2;
  for (let i = 0; i < lineX.length; i++) lineX[i] = Math.round(lineX[i]! - cx);
  for (let j = 0; j < lineY.length; j++) lineY[j] = Math.round(lineY[j]! - cy);

  const x0 = lineX[0]! - ROAD_X[0]! / 2, x1 = lineX[lineX.length - 1]! + ROAD_X[ROAD_X.length - 1]! / 2;
  const y0 = lineY[0]! - ROAD_Y[0]! / 2, y1 = lineY[lineY.length - 1]! + ROAD_Y[ROAD_Y.length - 1]! / 2;

  const roads: Road[] = [];
  lineX.forEach((x, i) => roads.push({ axis: 'y', at: x, width: ROAD_X[i]!, kind: ROAD_X[i]! > 20 ? 'avenue' : 'street', from: y0, to: y1 }));
  lineY.forEach((y, j) => roads.push({ axis: 'x', at: y, width: ROAD_Y[j]!, kind: ROAD_Y[j]! > 20 ? 'avenue' : 'street', from: x0, to: x1 }));
  const intersections: Intersection[] = [];
  lineX.forEach((x, i) => lineY.forEach((y, j) => intersections.push({ x, y, wx: ROAD_X[i]!, wy: ROAD_Y[j]!, phase: Math.floor(rnd() * 4) * 4 })));

  // Manzanas: las interiores y las del anillo exterior.
  const edges = (lines: number[], widths: number[], ring: number) => {
    const cuts: [number, number, boolean][] = [];
    cuts.push([lines[0]! - widths[0]! / 2 - ring, lines[0]! - widths[0]! / 2, true]);
    for (let i = 0; i < lines.length - 1; i++) cuts.push([lines[i]! + widths[i]! / 2, lines[i + 1]! - widths[i + 1]! / 2, false]);
    const n = lines.length - 1;
    cuts.push([lines[n]! + widths[n]! / 2, lines[n]! + widths[n]! / 2 + ring, true]);
    return cuts;
  };
  const colsX = edges(lineX, ROAD_X, RING), rowsY = edges(lineY, ROAD_Y, RING);
  const blocks: Rect[] = [];
  const buildings: Building[] = [];
  const features: CityData['features'] = [];
  const maxR = Math.hypot(x1 - x0, y1 - y0) / 2;

  const posts: Post[] = [];
  const lotRects: { r: Rect; edge: boolean; blk: Rect; dist: number }[] = [];
  const split = (r: Rect, depth: number, out: Rect[]) => {
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    const big = Math.max(w, h);
    if (big < 28 || (big < 40 && rnd() < 0.45 && depth > 0)) { out.push(r); return; }
    const alongX = w >= h;
    const t = 0.38 + rnd() * 0.24;
    if (alongX) { const m = Math.round(r.x0 + w * t); split({ ...r, x1: m }, depth + 1, out); split({ ...r, x0: m }, depth + 1, out); }
    else { const m = Math.round(r.y0 + h * t); split({ ...r, y1: m }, depth + 1, out); split({ ...r, y0: m }, depth + 1, out); }
  };

  for (const [bx0, bx1, ex] of colsX) {
    for (const [by0, by1, ey] of rowsY) {
      const blk: Rect = { x0: bx0, y0: by0, x1: bx1, y1: by1 };
      const edge = ex || ey;
      if (ex && ey) continue; // esquinas del anillo: no se alcanzan
      blocks.push({ x0: bx0 - SIDEWALK, y0: by0 - SIDEWALK, x1: bx1 + SIDEWALK, y1: by1 + SIDEWALK });
      const lots: Rect[] = [];
      split(blk, 0, lots);
      for (const r of lots) lotRects.push({ r, edge, blk, dist: Math.hypot((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2) / maxR });
    }
  }

  // Parcelas especiales: un santuario con torii, dos aparcamientos, un parque.
  const inner = lotRects.filter((l) => !l.edge && l.r.x1 - l.r.x0 >= 26 && l.r.y1 - l.r.y0 >= 24);
  const special = new Map<number, LotFeature>();
  const take = (kind: LotFeature, count: number) => {
    for (let k = 0; k < count && inner.length; k++) { const l = inner.splice(Math.floor(rnd() * inner.length), 1)[0]!; special.set(lotRects.indexOf(l), kind); }
  };
  take('shrine', 1); take('parking', 2); take('park', 1);

  lotRects.forEach((lot, index) => {
    const { r, edge, blk } = lot;
    const feature = special.get(index);
    if (feature) { features.push({ ...r, kind: feature }); return; }
    const gap = 0.7 + rnd() * 1.4;
    const f: Rect = { x0: r.x0 + (r.x0 === blk.x0 ? 0 : gap / 2), y0: r.y0 + (r.y0 === blk.y0 ? 0 : gap / 2), x1: r.x1 - (r.x1 === blk.x1 ? 0 : gap / 2), y1: r.y1 - (r.y1 === blk.y1 ? 0 : gap / 2) };
    // El borde de la manzana se retira un poco para que las fachadas no toquen la acera.
    const m = edge ? 0 : 0.6;
    f.x0 += m; f.y0 += m; f.x1 -= m; f.y1 -= m;
    const centre = 1 - Math.min(1, lot.dist * 1.15);
    const roll = rnd();
    let kind: BuildingKind;
    let height: number;
    if (edge) { kind = roll < 0.55 ? 'tower' : 'mid'; height = kind === 'tower' ? 60 + rnd() * 70 : 26 + rnd() * 24; }
    else if (roll < 0.1 + centre * 0.42) { kind = 'tower'; height = 48 + rnd() * 62 * (0.6 + centre * 0.5); }
    else if (roll < 0.52) { kind = 'mid'; height = 19 + rnd() * 24; }
    else if (roll < 0.9) { kind = 'shop'; height = 9 + rnd() * 7; }
    else { kind = 'house'; height = 6 + rnd() * 3; }
    const d = [blk.x1 - f.x1, blk.y1 - f.y1, f.x0 - blk.x0, f.y0 - blk.y0];
    let front: 0 | 1 | 2 | 3 = 0;
    for (let k = 1; k < 4; k++) if (d[k]! < d[front]!) front = k as 0 | 1 | 2 | 3;
    if (f.x1 - f.x0 < 7 || f.y1 - f.y0 < 7) return;
    const seedB = rnd();
    buildings.push({ ...f, kind, height, seed: seedB, front, edge });
    if (kind === 'shop' && !edge && rnd() < 0.6) {
      const t = 0.2 + rnd() * 0.6, o = 0.6;
      const vx = front === 0 ? f.x1 + o : front === 2 ? f.x0 - o : f.x0 + (f.x1 - f.x0) * t;
      const vy = front === 1 ? f.y1 + o : front === 3 ? f.y0 - o : f.y0 + (f.y1 - f.y0) * t;
      posts.push({ x: vx, y: vy, kind: 'vending', angle: front * (Math.PI / 2) });
    }
  });

  // Farolas, postes de luz y máquinas expendedoras en las aceras.
  const lamps: Lamp[] = [];
  const nearInter = (x: number, y: number, r: number) => intersections.some((it) => Math.abs(x - it.x) < it.wx / 2 + r && Math.abs(y - it.y) < it.wy / 2 + r);
  for (const road of roads) {
    const off = road.width / 2 - SIDEWALK / 2 - 0.2;
    const spacing = road.kind === 'avenue' ? 26 : 32;
    let side = 1;
    for (let t = road.from + 10; t < road.to - 6; t += spacing) {
      const x = road.axis === 'y' ? road.at + off * side : t, y = road.axis === 'y' ? t : road.at + off * side;
      side = -side;
      if (nearInter(x, y, 4)) continue;
      const pole = rnd() < 0.3;
      const tx = road.axis === 'y' ? x - side * -1.3 : x, ty = road.axis === 'y' ? y : y - side * -1.3;
      posts.push({ x, y, kind: pole ? 'pole' : 'lamp', tx, ty });
      const warm = rnd() < 0.72;
      if (!pole) lamps.push({ x: tx, y: ty, z: 8.6, color: warm ? '#ffbf73' : '#d8ecff', power: 0.9 + rnd() * 0.25 });
    }
  }
  for (const it of intersections) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const x = it.x + sx * (it.wx / 2 - SIDEWALK / 2), y = it.y + sy * (it.wy / 2 - SIDEWALK / 2);
      posts.push({ x, y, kind: 'signal' });
    }
    for (const s of [1, -1]) {
      const px = it.x + s * (it.wx / 2 - 1.0), py = it.y + s * (it.wy / 2 - 1.0);
      posts.push({ x: px, y: py, kind: 'lamp', tx: px - s * 1.1, ty: py - s * 1.1 });
      lamps.push({ x: px - s * 1.1, y: py - s * 1.1, z: 9.2, color: '#ffd19a', power: 1.15 });
    }
  }
  void pick;
  return { seed, bounds: [x0 - RING, y0 - RING, x1 + RING, y1 + RING], roads, intersections, blocks, buildings, features, posts, lamps, sidewalk: SIDEWALK };
}

/** Contorno del coche en la ciudad: edificios y postes como barreras sólidas. */
export class CityTrack extends Track {
  readonly city: CityData;

  constructor(city: CityData) {
    const route = cityRoute(city);
    const start = route[0]!, next = route[3]!;
    const data: TrackData = {
      id: 'city', name: 'Distrito Shinsei', bounds: city.bounds, length: route.length * 6, roadWidth: 16, center: route, walls: [],
      start: { x: start[0]!, y: start[1]!, heading: Math.atan2(next[1]! - start[1]!, next[0]! - start[0]!) }, lamps: city.lamps,
    };
    super(data);
    this.city = city;
    const add = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
      const s: Segment = { ax, ay, bx, by, nx, ny };
      this.insert(this.segments.push(s) - 1);
    };
    for (const b of city.buildings) {
      add(b.x0, b.y0, b.x1, b.y0, 0, -1); add(b.x1, b.y0, b.x1, b.y1, 1, 0);
      add(b.x1, b.y1, b.x0, b.y1, 0, 1); add(b.x0, b.y1, b.x0, b.y0, -1, 0);
    }
    for (const f of city.features) {
      if (f.kind === 'park' || f.kind === 'shrine') { // vallas: no se entra
        add(f.x0, f.y0, f.x1, f.y0, 0, -1); add(f.x1, f.y0, f.x1, f.y1, 1, 0);
        add(f.x1, f.y1, f.x0, f.y1, 0, 1); add(f.x0, f.y1, f.x0, f.y0, -1, 0);
      }
    }
    for (const p of city.posts) {
      const h = p.kind === 'vending' ? 0.45 : 0.22;
      add(p.x - h, p.y - h, p.x + h, p.y - h, 0, -1); add(p.x + h, p.y - h, p.x + h, p.y + h, 1, 0);
      add(p.x + h, p.y + h, p.x - h, p.y + h, 0, 1); add(p.x - h, p.y + h, p.x - h, p.y - h, -1, 0);
    }
  }
}

/** Ruta cerrada por el centro de los carriles (se circula por la izquierda, como en Japón). */
export function cityRoute(city: CityData): number[][] {
  const xs = city.roads.filter((r) => r.axis === 'y').map((r) => r.at).sort((a, b) => a - b);
  const ys = city.roads.filter((r) => r.axis === 'x').map((r) => r.at).sort((a, b) => a - b);
  const lane = 3.6;
  // Vuelta alrededor de las manzanas centrales, en sentido horario visto desde arriba (por la izquierda = interior).
  const xa = xs[1]! + lane, xb = xs[3]! - lane, ya = ys[1]! + lane, yb = ys[3]! - lane;
  const pts: number[][] = [];
  const line = (ax: number, ay: number, bx: number, by: number) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 6));
    for (let i = 0; i < n; i++) pts.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
  };
  line(xa, ya, xb, ya); line(xb, ya, xb, yb); line(xb, yb, xa, yb); line(xa, yb, xa, ya);
  return pts;
}
