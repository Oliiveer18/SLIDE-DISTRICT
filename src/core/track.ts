/** Geometría del circuito: barreras con rejilla espacial, línea central y distancias. */
export interface Lamp { x: number; y: number; z: number; color: string; power: number }

export interface TrackData {
  id: string;
  name: string;
  bounds: number[]; // [x0, y0, x1, y1]
  length: number;
  roadWidth: number;
  center: number[][];
  walls: number[][][]; // polilíneas cerradas
  start: { x: number; y: number; heading: number };
  lamps: Lamp[];
}

export interface Segment {
  ax: number; ay: number; bx: number; by: number;
  nx: number; ny: number; // normal unitaria hacia la pista
}

const CELL = 4;

export class Track {
  readonly segments: Segment[] = [];
  private readonly grid = new Map<number, number[]>();

  constructor(readonly data: TrackData) {
    for (const wall of data.walls) {
      for (let i = 0; i < wall.length; i++) {
        const a = wall[i]!;
        const b = wall[(i + 1) % wall.length]!;
        const [ax, ay, bx, by] = [a[0]!, a[1]!, b[0]!, b[1]!];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 1e-6) continue;
        let nx = -(by - ay) / len;
        let ny = (bx - ax) / len;
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        const c = data.center[this.nearestCenter(mx, my)]!;
        if ((c[0]! - mx) * nx + (c[1]! - my) * ny < 0) { nx = -nx; ny = -ny; }
        this.insert(this.segments.push({ ax, ay, bx, by, nx, ny }) - 1);
      }
    }
  }

  private key(i: number, j: number): number {
    return (i + 512) * 4096 + (j + 512);
  }

  protected insert(index: number): void {
    const s = this.segments[index]!;
    const i0 = Math.floor(Math.min(s.ax, s.bx) / CELL), i1 = Math.floor(Math.max(s.ax, s.bx) / CELL);
    const j0 = Math.floor(Math.min(s.ay, s.by) / CELL), j1 = Math.floor(Math.max(s.ay, s.by) / CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = this.key(i, j);
        const list = this.grid.get(k);
        if (list) list.push(index);
        else this.grid.set(k, [index]);
      }
    }
  }

  /** Segmentos cercanos a un punto (radio máximo: CELL). */
  near(x: number, y: number, out: Set<number>): void {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (const s of this.grid.get(this.key(i + di, j + dj)) ?? []) out.add(s);
      }
    }
  }

  nearestCenter(x: number, y: number): number {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.data.center.length; i++) {
      const c = this.data.center[i]!;
      const d = (c[0]! - x) ** 2 + (c[1]! - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
}
