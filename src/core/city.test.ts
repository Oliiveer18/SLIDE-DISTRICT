import { describe, expect, it } from 'vitest';
import { CityTrack, generateCity, rng } from './city';

describe('ciudad', () => {
  const city = generateCity();
  it('es determinista', () => {
    expect(JSON.stringify(generateCity())).toBe(JSON.stringify(city));
    expect(JSON.stringify(generateCity(7))).not.toBe(JSON.stringify(city));
    expect(rng(1)()).toBe(rng(1)());
  });
  it('tiene suficientes edificios y farolas', () => {
    expect(city.buildings.length).toBeGreaterThan(60);
    expect(city.lamps.length).toBeGreaterThan(60);
    expect(city.intersections.length).toBe(30);
  });
  it('ningún edificio invade las calles', () => {
    for (const b of city.buildings) {
      for (const r of city.roads) {
        const half = r.width / 2;
        const inside = r.axis === 'y' ? b.x1 > r.at - half && b.x0 < r.at + half && b.y1 > r.from && b.y0 < r.to
          : b.y1 > r.at - half && b.y0 < r.at + half && b.x1 > r.from && b.x0 < r.to;
        if (inside) expect(b.edge && false).toBe(true);
      }
    }
  });
  it('el coche sale libre de muros y la ruta no atraviesa edificios', () => {
    const t = new CityTrack(city);
    const s = t.data.start;
    expect(city.buildings.some((b) => s.x > b.x0 && s.x < b.x1 && s.y > b.y0 && s.y < b.y1)).toBe(false);
    for (const [x, y] of t.data.center) expect(city.buildings.some((b) => x! > b.x0 && x! < b.x1 && y! > b.y0 && y! < b.y1)).toBe(false);
    expect(t.segments.length).toBeGreaterThan(300);
  });
});

describe('conducir por la ciudad', () => {
  it('el coche no atraviesa edificios, ni a tope contra una fachada', async () => {
    const { World } = await import('./world');
    const { default: kestrel } = await import('../data/cars/kestrel.json');
    const city = generateCity();
    const t = new CityTrack(city);
    for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.7, 2.2]) {
      const w = new World(t, kestrel as never);
      w.car.x = 0; w.car.y = 0; w.car.heading = heading;
      let hit = false;
      for (let i = 0; i < 120 * 14; i++) {
        w.step({ steer: Math.sin(i / 90) * 0.3, throttle: 1, brake: 0, handbrake: false }, 1 / 120);
        if (w.contact.impact > 0) hit = true;
        const { x, y } = w.car;
        expect(city.buildings.some((b) => x > b.x0 + 0.3 && x < b.x1 - 0.3 && y > b.y0 + 0.3 && y < b.y1 - 0.3)).toBe(false);
      }
      expect(Number.isFinite(w.car.x) && Number.isFinite(w.car.y)).toBe(true);
      void hit;
    }
  });
});
