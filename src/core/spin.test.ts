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
  it('con freno de mano da 360° en menos de 7,5 s a 36 km/h, 9 s a 72 y 10 s a 108', () => {
    for (const [v, T] of [[10, 7.5], [20, 9], [30, 10]] as const) {
      expect(turned(v, (t) => ({ steer: 1, throttle: 1, brake: 0, handbrake: t < 0.6 }), T)).toBeGreaterThan(2 * Math.PI);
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

describe('derrape progresivo', () => {
  const angle = (v0: number, steer: number, gas: number): number => {
    const s = createCarState(0, 0, 0);
    s.vx = v0;
    for (let t = 0; t < 2.5; t += 1 / 120) {
      stepCar(s, kestrel as unknown as CarParams, { steer: t < 0.25 ? 0 : steer, throttle: gas, brake: 0, handbrake: false }, 1 / 120);
    }
    return (Math.abs(slipAngle(s)) * 180) / Math.PI;
  };
  it('más stick y más gas dan más ángulo, sin bajar nunca', () => {
    let last = -1;
    for (const st of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]) { const a = angle(20, st, 0.8); expect(a).toBeGreaterThanOrEqual(last - 2); last = a; }
    for (const v0 of [28, 32, 38]) {
      last = -1;
      for (const g of [0.3, 0.5, 0.7, 1]) { const a = angle(v0, 0.8, g); expect(a).toBeGreaterThanOrEqual(last - 2); last = a; }
    }
  });
  it('hay ángulos intermedios, no solo agarre o derrape completo', () => {
    const steps = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((st) => angle(20, st, 0.8));
    expect(steps.some((a) => a > 8 && a < 20)).toBe(true);
    expect(steps.some((a) => a >= 20 && a < 40)).toBe(true);
    expect(Math.max(...steps)).toBeGreaterThan(40);
  });
  it('con poco stick el coche apenas se desliza, a cualquier velocidad', () => {
    for (const v0 of [10, 20, 30, 38]) expect(angle(v0, 0.45, 1)).toBeLessThan(5);
  });
  it('girar normal no derrapa: a menos de 50 km/h, con gas a medias, no pasa de 5° ni con el stick a tope', () => {
    for (const v0 of [8, 12]) expect(angle(v0, 1, 0.5)).toBeLessThan(5);
  });
});

describe('velocidad en el derrape', () => {
  it('un derrape medio mantiene la velocidad: no pierde más del 25% en 4 s', () => {
    for (const v0 of [20, 28]) {
      const s = createCarState(0, 0, 0);
      s.vx = v0;
      for (let t = 0; t < 4; t += 1 / 120) {
        stepCar(s, kestrel as unknown as CarParams, { steer: t < 0.25 ? 0 : 0.7, throttle: 1, brake: 0, handbrake: false }, 1 / 120);
      }
      expect(Math.hypot(s.vx, s.vy)).toBeGreaterThan(v0 * 0.75);
    }
  });
});

describe('donut sostenido', () => {
  const donut = (v0: number, hb: number, T: number) => {
    const s = createCarState(0, 0, 0);
    s.vx = v0;
    let total = 0, prev = 0, minSpeed = Infinity, far = 0;
    for (let t = 0; t < T; t += 1 / 120) {
      stepCar(s, kestrel as unknown as CarParams, { steer: t < 0.2 ? 0 : 1, throttle: 1, brake: 0, handbrake: t > 0.2 && t < 0.2 + hb }, 1 / 120);
      total += s.heading - prev; prev = s.heading;
      if (t > 3) minSpeed = Math.min(minSpeed, Math.hypot(s.vx, s.vy));
      far = Math.max(far, Math.hypot(s.x, s.y));
    }
    return { turns: total / (2 * Math.PI), minSpeed, far };
  };
  it('con freno de mano a baja velocidad se queda dando vueltas: no se para y no se aleja', () => {
    for (const v0 of [6, 10]) {
      const r = donut(v0, 0.5, 12);
      expect(r.turns).toBeGreaterThan(3);
      expect(r.minSpeed).toBeGreaterThan(8);
      expect(r.far).toBeLessThan(25);
    }
  });
});
