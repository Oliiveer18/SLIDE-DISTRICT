import { describe, expect, it } from 'vitest';
import { createCarState, stepCar, type CarInput, type CarParams } from './vehicle';
import kestrel from '../data/cars/kestrel.json';

function turned(v0: number, input: (t: number) => CarInput, T: number): number {
  const s = createCarState(0, 0, 0);
  s.vx = v0;
  const dt = 1 / 120;
  let total = 0;
  let prev = s.heading;
  for (let t = 0; t < T; t += dt) {
    stepCar(s, kestrel as unknown as CarParams, input(t), dt);
    total += s.heading - prev;
    prev = s.heading;
  }
  return Math.abs(total);
}

describe('vuelta completa', () => {
  const gas = (): CarInput => ({ steer: 1, throttle: 1, brake: 0, handbrake: false });
  it('stick a fondo con gas da 360° a 36, 72 y 108 km/h', () => {
    for (const v of [10, 20, 30]) expect(turned(v, gas, 7)).toBeGreaterThan(2 * Math.PI);
  });
  it('con freno de mano da 360° en menos de 4 s', () => {
    for (const v of [10, 20, 30]) {
      expect(turned(v, (t) => ({ steer: 1, throttle: 1, brake: 0, handbrake: t < 0.6 }), 4)).toBeGreaterThan(2 * Math.PI);
    }
  });
});
