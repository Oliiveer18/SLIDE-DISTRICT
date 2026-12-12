import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/core/autopilot';
import { collide } from '../src/core/collision';
import { FIXED_DT } from '../src/core/loop';
import { Track, type TrackData } from '../src/core/track';
import { createCarState, slipAngle, speedOf, type CarParams } from '../src/core/vehicle';
import { World } from '../src/core/world';
import kestrel from '../src/data/cars/kestrel.json';
import harbor from '../src/data/tracks/harbor.json';

const track = new Track(harbor as TrackData);
const car = kestrel as CarParams;

describe('barreras del muelle', () => {
  it('el coche no atraviesa una barrera ni a velocidad máxima', () => {
    for (let i = 0; i < harbor.center.length; i += 9) {
      for (const side of [1, -1]) {
        const c = harbor.center[i]!, d = harbor.center[(i + 1) % harbor.center.length]!;
        const h = Math.atan2(d[1]! - c[1]!, d[0]! - c[0]!) + side * Math.PI / 2;
        const s = createCarState(c[0]!, c[1]!, h);
        s.vx = Math.cos(h) * 50;
        s.vy = Math.sin(h) * 50;
        let hit = 0;
        for (let k = 0; k < 120; k++) {
          s.x += s.vx * FIXED_DT;
          s.y += s.vy * FIXED_DT;
          hit = Math.max(hit, collide(s, car, track).impact);
        }
        const n = harbor.center[track.nearestCenter(s.x, s.y)]!;
        expect(Math.hypot(s.x - n[0]!, s.y - n[1]!)).toBeLessThan(harbor.roadWidth / 2 + 0.5);
        expect(hit).toBeGreaterThan(10);
      }
    }
  });

  it('en la línea de salida no toca nada', () => {
    const world = new World(track, car);
    expect(collide(world.car, car, track).impact).toBe(0);
  });
});

describe('conductor automático (sirve para la prueba de estabilidad)', () => {
  it('rueda 5 minutos sin salirse ni quedarse atascado, y derrapa', () => {
    const world = new World(track, car);
    const pilot = new Autopilot();
    let distance = 0, slow = 0, worstSlow = 0, sliding = 0, crashes = 0;
    for (let i = 0; i < 300 / FIXED_DT; i++) {
      const contact = world.step(pilot.input(world.car, track, FIXED_DT), FIXED_DT);
      const v = speedOf(world.car);
      distance += v * FIXED_DT;
      slow = v < 1.5 ? slow + FIXED_DT : 0;
      worstSlow = Math.max(worstSlow, slow);
      if (v > 8 && Math.abs(slipAngle(world.car)) > 0.26) sliding += FIXED_DT;
      if (contact.impact > 6) crashes++;
      expect(Number.isFinite(world.car.x + world.car.y + world.car.heading)).toBe(true);
    }
    console.log({ distance: Math.round(distance), worstSlow, sliding: Math.round(sliding), crashes, score: world.scorer.banked });
    expect(distance).toBeGreaterThan(2000);
    expect(worstSlow).toBeLessThan(3);
    expect(sliding).toBeGreaterThan(20);
  });
});
