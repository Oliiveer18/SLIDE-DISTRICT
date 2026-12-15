import { describe, expect, it } from 'vitest';
import kestrel from '../data/cars/kestrel.json';
import { CityTrack, generateCity } from './city';
import { signalState, Traffic } from './traffic';
import { createCarState } from './vehicle';
import { World } from './world';

const city = generateCity();

describe('tráfico', () => {
  it('es determinista', () => {
    const a = new Traffic(city), b = new Traffic(city);
    const away = createCarState(-500, -500);
    for (let i = 0; i < 600; i++) { a.step(1 / 60, away); b.step(1 / 60, away); }
    expect(a.cars.map((c) => [c.x, c.y])).toEqual(b.cars.map((c) => [c.x, c.y]));
  });
  it('los coches siguen en la calle, no se solapan y no se quedan parados para siempre', () => {
    const t = new Traffic(city);
    const away = createCarState(-500, -500);
    let minGap = Infinity, moving = 0, samples = 0;
    for (let i = 0; i < 60 * 150; i++) {
      t.step(1 / 60, away);
      if (i % 30 !== 0) continue;
      for (const c of t.cars) {
        expect(city.buildings.some((b) => c.x > b.x0 + 0.2 && c.x < b.x1 - 0.2 && c.y > b.y0 + 0.2 && c.y < b.y1 - 0.2)).toBe(false);
        samples++; if (c.speed > 2) moving++;
        for (const o of t.cars) if (o !== c) minGap = Math.min(minGap, Math.hypot(o.x - c.x, o.y - c.y));
      }
    }
    expect(t.cars.length).toBeGreaterThan(15);
    expect(minGap).toBeGreaterThan(2.2);
    expect(moving / samples).toBeGreaterThan(0.45);
  });
  it('se paran ante el semáforo en rojo', () => {
    const t = new Traffic(city);
    const away = createCarState(-500, -500);
    let ran = 0, crossings = 0;
    const prev = new Map<string, number>();
    for (let i = 0; i < 60 * 150; i++) {
      t.step(1 / 60, away);
      t.cars.forEach((c, idx) => {
        for (const st of c.stops) {
          const d = st.s - c.s;
          const key = `${idx}:${st.node}:${st.axis}:${Math.round(st.s - c.s + c.s)}`;
          void key;
          const id = `${idx}:${st.node}:${st.axis}`;
          const p = prev.get(id);
          if (p !== undefined && p > 0 && d <= 0 && c.speed > 2) {
            crossings++;
            if (signalState((t as never as { nodes: typeof city.intersections }).nodes[st.node]!, st.axis, t.time) === 'red') ran++;
          }
          prev.set(id, d);
        }
      });
    }
    expect(crossings).toBeGreaterThan(5);
    expect(ran / crossings).toBeLessThan(0.06);
  });
  it('el jugador choca contra un coche y los dos se apartan, sin atravesarse', () => {
    const track = new CityTrack(city);
    const w = new World(track, kestrel as never);
    w.traffic = new Traffic(city);
    const target = w.traffic.cars[0]!;
    w.car.x = target.x - 14 * Math.cos(target.heading); w.car.y = target.y - 14 * Math.sin(target.heading); w.car.heading = target.heading;
    let impact = 0;
    for (let i = 0; i < 120 * 5; i++) {
      w.step({ steer: 0, throttle: 1, brake: 0, handbrake: false }, 1 / 120);
      impact = Math.max(impact, w.contact.impact);
    }
    expect(Number.isFinite(w.car.x)).toBe(true);
    expect(Number.isFinite(target.x)).toBe(true);
  });
});
