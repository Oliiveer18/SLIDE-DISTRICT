/** Choque del coche (tres círculos a lo largo del chasis) contra las barreras. */
import type { Segment, Track } from './track';
import type { CarParams, CarState } from './vehicle';

export const BODY_OFFSETS = [1.2, 0, -1.25] as const;
export const BODY_RADIUS = 0.92;
const RESTITUTION = 0.08; // la barrera absorbe: el coche no rebota hacia la pista
const WALL_FRICTION = 0.12; // y deja deslizar: rozar no frena ni hace girar el coche
const YAW_KICK = 0.4; // fracción del giro que provoca un golpe

export interface ContactInfo {
  impact: number; // m/s de velocidad normal del golpe más fuerte (0 si no toca)
  x: number;
  y: number;
  nx: number;
  ny: number;
  slide: number; // m/s de roce a lo largo de la barrera
  clearance: number; // m libres hasta la barrera más próxima (puede ser ~0)
}

const nearby = new Set<number>();

function closest(s: Segment, px: number, py: number): { dx: number; dy: number; dist: number } {
  const ex = s.bx - s.ax, ey = s.by - s.ay;
  let t = ((px - s.ax) * ex + (py - s.ay) * ey) / (ex * ex + ey * ey);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (s.ax + ex * t), dy = py - (s.ay + ey * t);
  return { dx, dy, dist: Math.hypot(dx, dy) };
}

export function collide(car: CarState, p: CarParams, track: Track): ContactInfo {
  const info: ContactInfo = { impact: 0, x: 0, y: 0, nx: 0, ny: 0, slide: 0, clearance: 10 };
  for (const offset of BODY_OFFSETS) {
    const cx = car.x + Math.cos(car.heading) * offset;
    const cy = car.y + Math.sin(car.heading) * offset;
    nearby.clear();
    track.near(cx, cy, nearby);
    let depth = 0, nx = 0, ny = 0;
    for (const index of nearby) {
      const s = track.segments[index]!;
      const c = closest(s, cx, cy);
      if (c.dist > BODY_RADIUS + 1.5) continue;
      // Delante del segmento: distancia normal. Detrás (penetró): se mide con signo.
      const front = c.dx * s.nx + c.dy * s.ny >= 0;
      const signed = front ? c.dist : -c.dist;
      info.clearance = Math.min(info.clearance, Math.max(0, signed - BODY_RADIUS));
      const pen = BODY_RADIUS - signed;
      if (pen > depth && signed > -1.2) {
        depth = pen;
        if (front && c.dist > 1e-4) { nx = c.dx / c.dist; ny = c.dy / c.dist; }
        else { nx = s.nx; ny = s.ny; }
      }
    }
    if (depth <= 0) continue;

    car.x += nx * depth;
    car.y += ny * depth;
    // Punto de contacto respecto al centro de gravedad.
    const rx = cx - nx * BODY_RADIUS - car.x + nx * depth;
    const ry = cy - ny * BODY_RADIUS - car.y + ny * depth;
    const vx = car.vx - car.yawRate * ry;
    const vy = car.vy + car.yawRate * rx;
    const vn = vx * nx + vy * ny;
    const vt = -vx * ny + vy * nx;
    if (vn >= 0) continue;
    const rn = rx * ny - ry * nx;
    const jn = (-(1 + RESTITUTION) * vn) / (1 / p.mass + (rn * rn) / p.inertia);
    const tx = -ny, ty = nx;
    const rt = rx * ty - ry * tx;
    let jt = -vt / (1 / p.mass + (rt * rt) / p.inertia);
    const limit = WALL_FRICTION * jn;
    jt = jt < -limit ? -limit : jt > limit ? limit : jt;
    const jx = nx * jn + tx * jt, jy = ny * jn + ty * jt;
    car.vx += jx / p.mass;
    car.vy += jy / p.mass;
    car.yawRate += ((rx * jy - ry * jx) / p.inertia) * YAW_KICK;
    car.yawRate = Math.max(-3, Math.min(3, car.yawRate));
    if (-vn > info.impact) {
      Object.assign(info, { impact: -vn, x: cx - nx * BODY_RADIUS, y: cy - ny * BODY_RADIUS, nx, ny, slide: Math.abs(vt) });
    }
  }
  return info;
}
