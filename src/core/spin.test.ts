import { describe, expect, it } from 'vitest';
import { createCarState, slipAngle, stepCar, type CarInput, type CarParams } from './vehicle';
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
  it('stick a fondo con gas da 360° en menos de 9 s a 36, 72 y 108 km/h', () => {
    for (const v of [10, 20, 30]) expect(turned(v, gas, 9)).toBeGreaterThan(2 * Math.PI);
  });
  it('con freno de mano da 360° en menos de 7,5 s', () => {
    for (const v of [10, 20, 30]) {
      expect(turned(v, (t) => ({ steer: 1, throttle: 1, brake: 0, handbrake: t < 0.6 }), 7.5)).toBeGreaterThan(2 * Math.PI);
    }
  });
});

describe('curva derrapando', () => {
  it('con gas, freno de mano corto y stick a fondo el derrape no pasa de 55° y la curva sale', () => {
    for (const v0 of [15, 20, 25]) {
      const s = createCarState(0, 0, 0);
      s.vx = v0;
      let peak = 0;
      for (let t = 0; t < 2; t += 1 / 120) {
        stepCar(s, kestrel as unknown as CarParams, { steer: t > 0.2 && s.heading < 1.3 ? 1 : 0, throttle: 1, brake: 0, handbrake: t > 0.2 && t < 0.55 }, 1 / 120);
        peak = Math.max(peak, Math.abs(slipAngle(s)));
      }
      expect(peak).toBeLessThan(0.97);
      expect(s.heading).toBeGreaterThan(0.9);
    }
  });
});
