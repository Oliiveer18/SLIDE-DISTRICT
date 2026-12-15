/** Tráfico de la ciudad: coches que siguen carriles por la izquierda, respetan semáforos y se apartan del jugador. */
import { BODY_OFFSETS, BODY_RADIUS } from './collision';
import { type CityData, type Intersection, rng } from './city';
import type { CarState } from './vehicle';

const CYCLE = 24;
export type Light = 'green' | 'yellow' | 'red';

/** Estado del semáforo para un sentido de marcha ('x' o 'y') en el instante t. */
export function signalState(it: Intersection, axis: 'x' | 'y', t: number): Light {
  const k = (t + it.phase * 1.7) % CYCLE;
  const [g0, y0] = axis === 'x' ? [0, 9] : [12, 21];
  if (k >= g0 && k < y0) return 'green';
  if (k >= y0 && k < y0 + 2) return 'yellow';
  return 'red';
}

const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const SW = 3.4;
const CAR_LEN = 4.4;
const TRAFFIC_OFFSETS = [1.2, -1.2] as const;
const TRAFFIC_RADIUS = 1.0;

interface Edge { from: number; to: number; dir: number }

export interface TrafficCar {
  x: number; y: number; heading: number; speed: number;
  braking: boolean;
  color: number; // 0..1, matiz
  model: number; // 0..2
  // interno
  pts: number[]; cum: number[]; s: number; target: number; lane: number;
  stops: { s: number; node: number; axis: 'x' | 'y' }[];
  ox: number; oy: number; ovx: number; ovy: number; hit: number; yaw: number; yawV: number;
  edgeDir: number; node: number; // nodo al que se dirige
}

export interface Hit { impact: number; x: number; y: number; nx: number; ny: number }

export class Traffic {
  cars: TrafficCar[] = [];
  time = 0;
  private readonly rnd: () => number;
  private readonly xs: number[];
  private readonly ys: number[];
  private readonly halfX: number[];
  private readonly halfY: number[];
  private readonly nodes: Intersection[];
  private readonly lane: (axis: 'x' | 'y', i: number) => number;
  /** Cuenta de cada coche que está cerca de pasar rozando al jugador. */
  private readonly armed = new Map<TrafficCar, number>();

  constructor(private readonly city: CityData, count = 22, seed = 77) {
    this.rnd = rng(seed);
    const vr = city.roads.filter((r) => r.axis === 'y').sort((a, b) => a.at - b.at);
    const hr = city.roads.filter((r) => r.axis === 'x').sort((a, b) => a.at - b.at);
    this.xs = vr.map((r) => r.at);
    this.ys = hr.map((r) => r.at);
    this.halfX = vr.map((r) => r.width / 2 - SW);
    this.halfY = hr.map((r) => r.width / 2 - SW);
    this.nodes = [];
    for (let i = 0; i < this.xs.length; i++) for (let j = 0; j < this.ys.length; j++) this.nodes.push(city.intersections.find((n) => n.x === this.xs[i] && n.y === this.ys[j])!);
    this.lane = (axis, k) => (axis === 'y' ? this.halfX[k]! : this.halfY[k]!) * 0.5;
    for (let n = 0; n < count; n++) this.spawn();
  }

  private node(i: number, j: number): number { return i * this.ys.length + j; }
  private ij(n: number): [number, number] { return [Math.floor(n / this.ys.length), n % this.ys.length]; }

  private neighbour(n: number, dir: number): number {
    const [i, j] = this.ij(n);
    const ni = i + DIRS[dir]![0], nj = j + DIRS[dir]![1];
    if (ni < 0 || nj < 0 || ni >= this.xs.length || nj >= this.ys.length) return -1;
    return this.node(ni, nj);
  }

  /** Punto de entrada (E) o salida (S) de un cruce para una dirección, sobre el carril de esa calle. */
  private gate(n: number, dir: number, entering: boolean): [number, number] {
    const [i, j] = this.ij(n);
    const [dx, dy] = DIRS[dir]!;
    const axis: 'x' | 'y' = dir % 2 === 0 ? 'x' : 'y';
    const half = axis === 'x' ? this.halfY[j]! : this.halfX[i]!;
    const crossHalf = axis === 'x' ? this.halfX[i]! : this.halfY[j]!;
    const off = this.lane(axis, axis === 'x' ? j : i);
    void half;
    const d = (entering ? -1 : 1) * crossHalf;
    return [this.xs[i]! + dx * d - dy * off, this.ys[j]! + dy * d + dx * off];
  }

  private append(c: TrafficCar, pts: [number, number][]): void {
    for (const p of pts) {
      const n = c.pts.length / 2;
      if (n > 0) {
        const px = c.pts[n * 2 - 2]!, py = c.pts[n * 2 - 1]!;
        const d = Math.hypot(p[0] - px, p[1] - py);
        if (d < 1e-4) continue;
        c.cum.push(c.cum[n - 1]! + d);
      } else c.cum.push(0);
      c.pts.push(p[0], p[1]);
    }
  }

  /** Enlaza el tramo hasta el siguiente cruce, la curva por dentro y la elección de salida. */
  private extend(c: TrafficCar): void {
    const n = c.node;
    const [E0, E1] = this.gate(n, c.edgeDir, true);
    this.append(c, [[E0, E1]]);
    // Elección: recto 60 %, izquierda 20 %, derecha 20 %; sin dar la vuelta y sin salir del mapa.
    const options: number[] = [];
    for (const turn of [0, 0, 0, 1, 3]) {
      const d = (c.edgeDir + turn) % 4;
      if (this.neighbour(n, d) >= 0) options.push(d);
    }
    const next = options[Math.floor(this.rnd() * options.length)] ?? (c.edgeDir + 2) % 4;
    const [S0, S1] = this.gate(n, next, false);
    const sIdx = c.cum.length - 1;
    c.stops.push({ s: c.cum[sIdx]! - 5.0 - 2.3, node: n, axis: c.edgeDir % 2 === 0 ? 'x' : 'y' });
    if (next === c.edgeDir) this.append(c, [[S0, S1]]);
    else {
      const [dx, dy] = DIRS[c.edgeDir]!;
      const t = (S0 - E0) * dx + (S1 - E1) * dy;
      const cx = E0 + dx * t, cy = E1 + dy * t;
      const pts: [number, number][] = [];
      for (let k = 1; k <= 8; k++) { const u = k / 8; pts.push([(1 - u) * (1 - u) * E0 + 2 * u * (1 - u) * cx + u * u * S0, (1 - u) * (1 - u) * E1 + 2 * u * (1 - u) * cy + u * u * S1]); }
      this.append(c, pts);
    }
    c.edgeDir = next;
    c.node = this.neighbour(n, next);
    // Tramo hasta el siguiente cruce.
    const [F0, F1] = this.gate(c.node, next, true);
    const steps = Math.max(1, Math.round(Math.hypot(F0 - S0, F1 - S1) / 12));
    const mid: [number, number][] = [];
    for (let k = 1; k < steps; k++) mid.push([S0 + ((F0 - S0) * k) / steps, S1 + ((F1 - S1) * k) / steps]);
    this.append(c, mid);
  }

  private spawn(): void {
    for (let attempt = 0; attempt < 60; attempt++) {
      const from = Math.floor(this.rnd() * this.nodes.length);
      const dir = Math.floor(this.rnd() * 4);
      const to = this.neighbour(from, dir);
      if (to < 0) continue;
      const [S0, S1] = this.gate(from, dir, false);
      const c: TrafficCar = {
        x: S0, y: S1, heading: Math.atan2(DIRS[dir]![1], DIRS[dir]![0]), speed: 0, braking: false, color: this.rnd(), model: Math.floor(this.rnd() * 3),
        pts: [S0, S1], cum: [0], s: 0, target: 9 + this.rnd() * 5, lane: 0, stops: [],
        ox: 0, oy: 0, ovx: 0, ovy: 0, hit: 0, yaw: 0, yawV: 0, edgeDir: dir, node: to,
      };
      // Que no nazca encima de otro coche.
      let ok = true;
      for (const o of this.cars) if (Math.hypot(o.x - S0, o.y - S1) < 16) ok = false;
      if (!ok) continue;
      const [F0, F1] = this.gate(to, dir, true);
      const steps = Math.max(1, Math.round(Math.hypot(F0 - S0, F1 - S1) / 12));
      const mid: [number, number][] = [];
      for (let k = 1; k < steps; k++) mid.push([S0 + ((F0 - S0) * k) / steps, S1 + ((F1 - S1) * k) / steps]);
      this.append(c, mid);
      this.extend(c);
      this.extend(c);
      c.s = this.rnd() * Math.max(1, c.cum[1]! * 0.5);
      c.speed = c.target * 0.6;
      this.place(c);
      if (this.cars.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 14)) continue;
      this.cars.push(c);
      return;
    }
  }

  private place(c: TrafficCar): void {
    // Posición y rumbo sobre la ruta en c.s.
    const n = c.cum.length;
    let k = 0;
    while (k < n - 2 && c.cum[k + 1]! < c.s) k++;
    const a = c.cum[k]!, b = c.cum[k + 1]!;
    const u = b > a ? Math.min(1, Math.max(0, (c.s - a) / (b - a))) : 0;
    const x = c.pts[k * 2]! + (c.pts[k * 2 + 2]! - c.pts[k * 2]!) * u, y = c.pts[k * 2 + 1]! + (c.pts[k * 2 + 3]! - c.pts[k * 2 + 1]!) * u;
    // Rumbo: promedio con un punto algo más adelante para que las curvas no den saltos.
    let k2 = k;
    const ahead = c.s + 1.6;
    while (k2 < n - 2 && c.cum[k2 + 1]! < ahead) k2++;
    const a2 = c.cum[k2]!, b2 = c.cum[k2 + 1]!;
    const u2 = b2 > a2 ? Math.min(1, Math.max(0, (ahead - a2) / (b2 - a2))) : 0;
    const x2 = c.pts[k2 * 2]! + (c.pts[k2 * 2 + 2]! - c.pts[k2 * 2]!) * u2, y2 = c.pts[k2 * 2 + 1]! + (c.pts[k2 * 2 + 3]! - c.pts[k2 * 2 + 1]!) * u2;
    const h = Math.atan2(y2 - y, x2 - x);
    c.x = x + c.ox; c.y = y + c.oy;
    c.heading = h + c.yaw;
  }

  private signalFor(stop: { node: number; axis: 'x' | 'y' }): Light {
    return signalState(this.nodes[stop.node]!, stop.axis, this.time);
  }

  step(dt: number, player: CarState): void {
    this.time += dt;
    for (const c of this.cars) {
      // Mantener la ruta larga y soltar lo ya recorrido.
      while (c.cum[c.cum.length - 1]! - c.s < 60) this.extend(c);
      if (c.s > 40) {
        let k = 0;
        while (k < c.cum.length - 2 && c.cum[k + 1]! < c.s - 10) k++;
        if (k > 0) {
          const base = c.cum[k]!;
          c.pts.splice(0, k * 2);
          c.cum.splice(0, k);
          for (let i = 0; i < c.cum.length; i++) c.cum[i]! -= base;
          c.s -= base;
          for (const st of c.stops) st.s -= base;
        }
      }
      let vd = c.target;
      // Curvas: más despacio al acercarse a un giro.
      const lookEnd = c.cum[c.cum.length - 1]!;
      void lookEnd;
      // Semáforo.
      let stopFor = Infinity;
      while (c.stops.length && c.stops[0]!.s < c.s - 9) c.stops.shift();
      const next = c.stops.find((st) => st.s > c.s - 1.2);
      if (next) {
        const dist = next.s - c.s;
        const light = this.signalFor(next);
        const brakeDist = (c.speed * c.speed) / (2 * 4.5);
        if (light === 'red' || (light === 'yellow' && dist > brakeDist * 0.7 + 1.5)) stopFor = Math.max(0, dist);
      }
      if (stopFor < Infinity) vd = Math.min(vd, Math.sqrt(2 * 3.6 * stopFor));
      // Coche que va delante (otros y jugador).
      const hx = Math.cos(c.heading), hy = Math.sin(c.heading);
      let gap = Infinity, lead = 0;
      const consider = (x: number, y: number, vx: number, vy: number, hxx: number, hyy: number) => {
        const rx = x - c.x, ry = y - c.y;
        const ahead = rx * hx + ry * hy, lateral = Math.abs(rx * hy - ry * hx);
        if (ahead > 0.5 && ahead < 30 && lateral < 2.1 && hxx * hx + hyy * hy > 0.3) {
          const g = ahead - CAR_LEN;
          if (g < gap) { gap = g; lead = Math.max(0, vx * hx + vy * hy); }
        }
      };
      for (const o of this.cars) if (o !== c) consider(o.x, o.y, Math.cos(o.heading) * o.speed, Math.sin(o.heading) * o.speed, Math.cos(o.heading), Math.sin(o.heading));
      consider(player.x, player.y, player.vx, player.vy, Math.cos(player.heading), Math.sin(player.heading));
      // Cruces de trayectoria (giros, cruces): cede el que llegaría más tarde al punto de encuentro.
      const cvx = Math.cos(c.heading) * c.speed, cvy = Math.sin(c.heading) * c.speed;
      const yieldTo = (ox: number, oy: number, ovx: number, ovy: number, order: number) => {
        const rx = ox - c.x, ry = oy - c.y, vx = ovx - cvx, vy = ovy - cvy;
        const vv = vx * vx + vy * vy;
        if (vv < 0.04 || rx * rx + ry * ry > 900) return;
        const tca = -(rx * vx + ry * vy) / vv;
        if (tca < 0 || tca > 2.8) return;
        const mx = rx + vx * tca, my = ry + vy * tca;
        if (mx * mx + my * my > 3.3 * 3.3) return;
        const mine = c.speed * tca, theirs = Math.hypot(ovx, ovy) * tca;
        if (mine > theirs + 0.6 || (Math.abs(mine - theirs) <= 0.6 && order > 0)) vd = Math.min(vd, Math.max(0, mine - 4.2) * 0.9);
      };
      for (let k = 0; k < this.cars.length; k++) { const o = this.cars[k]!; if (o !== c) yieldTo(o.x, o.y, Math.cos(o.heading) * o.speed, Math.sin(o.heading) * o.speed, this.cars.indexOf(c) - k); }
      yieldTo(player.x, player.y, player.vx, player.vy, 1);
      if (gap < Infinity) vd = Math.min(vd, Math.max(0, lead + 0.45 * (gap - 3.5)), Math.sqrt(2 * 4 * Math.max(0, gap - 2.5)) + lead * 0.5);
      // Curva.
      const nextTurn = this.turnAhead(c);
      if (nextTurn) vd = Math.min(vd, 7);
      if (c.hit > 0) { c.hit -= dt; vd = 0; }
      const dv = vd - c.speed;
      c.braking = dv < -0.8;
      c.speed += Math.max(-7.5 * dt, Math.min(2.4 * dt, dv));
      if (c.speed < 0) c.speed = 0;
      c.s += c.speed * dt;
      // El empujón del jugador se disipa y el coche vuelve a su carril.
      c.ox += c.ovx * dt; c.oy += c.ovy * dt;
      const damp = Math.exp(-1.7 * dt);
      c.ovx *= damp; c.ovy *= damp;
      const back = c.hit > 0 ? 1 : Math.exp(-0.7 * dt);
      c.ox *= back; c.oy *= back;
      c.yaw += c.yawV * dt; c.yawV *= damp; if (c.hit <= 0) c.yaw *= Math.exp(-1.2 * dt);
      this.place(c);
    }
  }

  private turnAhead(c: TrafficCar): boolean {
    // ¿Hay una curva en los próximos 14 m? Mira el cambio de rumbo entre dos puntos de la ruta.
    const n = c.cum.length;
    let k = 0;
    while (k < n - 2 && c.cum[k + 1]! < c.s) k++;
    const h0 = Math.atan2(c.pts[k * 2 + 3]! - c.pts[k * 2 + 1]!, c.pts[k * 2 + 2]! - c.pts[k * 2]!);
    for (let m = k + 1; m < n - 1 && c.cum[m]! < c.s + 14; m++) {
      const h = Math.atan2(c.pts[m * 2 + 3]! - c.pts[m * 2 + 1]!, c.pts[m * 2 + 2]! - c.pts[m * 2]!);
      let d = h - h0;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) > 0.35) return true;
    }
    return false;
  }

  /** Choque del coche del jugador contra el tráfico. Devuelve el golpe más fuerte y empuja a ambos. */
  collidePlayer(car: CarState, mass = 1150): Hit | null {
    let best: Hit | null = null;
    const cp = Math.cos(car.heading), sp = Math.sin(car.heading);
    for (const t of this.cars) {
      if (Math.hypot(t.x - car.x, t.y - car.y) > 7) continue;
      const ct = Math.cos(t.heading), st = Math.sin(t.heading);
      for (const po of BODY_OFFSETS) for (const to of TRAFFIC_OFFSETS) {
        const px = car.x + cp * po, py = car.y + sp * po, tx = t.x + ct * to, ty = t.y + st * to;
        const dx = px - tx, dy = py - ty, d = Math.hypot(dx, dy), min = BODY_RADIUS + TRAFFIC_RADIUS;
        if (d >= min || d < 1e-6) continue;
        const nx = dx / d, ny = dy / d, depth = min - d;
        const tvx = Math.cos(t.heading) * t.speed + t.ovx, tvy = Math.sin(t.heading) * t.speed + t.ovy;
        const rel = (car.vx - tvx) * nx + (car.vy - tvy) * ny;
        // Separación repartida según la masa.
        const mt = 1400, wP = mt / (mass + mt), wT = 1 - wP;
        car.x += nx * depth * wP; car.y += ny * depth * wP;
        t.ox -= nx * depth * wT; t.oy -= ny * depth * wT;
        if (rel < 0) {
          const j = (-(1 + 0.25) * rel) / (1 / mass + 1 / mt);
          car.vx += (j / mass) * nx; car.vy += (j / mass) * ny;
          t.ovx -= (j / mt) * nx; t.ovy -= (j / mt) * ny;
          t.yawV += -(j / mt) * ((ct * to) * ny - (st * to) * nx) * 0.5;
          t.hit = 2.2;
          if (!best || -rel > best.impact) best = { impact: -rel, x: (px + tx) / 2, y: (py + ty) / 2, nx, ny };
        }
      }
    }
    return best;
  }

  /** Pasar rozando a un coche a buena velocidad: devuelve el bonus (0 si no hay). */
  nearMiss(car: CarState): number {
    const speed = Math.hypot(car.vx, car.vy);
    let bonus = 0;
    const cp = Math.cos(car.heading), sp = Math.sin(car.heading);
    for (const t of this.cars) {
      const gapNow = this.gap(car, t, cp, sp);
      const prev = this.armed.get(t) ?? Infinity;
      if (t.hit > 0) { this.armed.delete(t); continue; }
      if (gapNow < 1.8 && speed > 11) {
        this.armed.set(t, Math.min(prev, gapNow));
      } else if (prev < Infinity) {
        // Se alejó: premio proporcional a lo cerca y a lo rápido que pasó.
        if (gapNow > 2.2 && prev > 0.05) bonus += Math.round(140 + (1.8 - prev) * 160 + speed * 6);
        if (gapNow > 2.2) this.armed.delete(t);
      }
    }
    return bonus;
  }

  private gap(car: CarState, t: TrafficCar, cp: number, sp: number): number {
    if (Math.hypot(t.x - car.x, t.y - car.y) > 9) return Infinity;
    const ct = Math.cos(t.heading), st = Math.sin(t.heading);
    let best = Infinity;
    for (const po of BODY_OFFSETS) for (const to of TRAFFIC_OFFSETS) {
      const d = Math.hypot(car.x + cp * po - (t.x + ct * to), car.y + sp * po - (t.y + st * to));
      best = Math.min(best, d - BODY_RADIUS - TRAFFIC_RADIUS);
    }
    return best;
  }
}
