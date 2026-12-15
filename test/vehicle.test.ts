import { describe, expect, it } from 'vitest';
import { FIXED_DT, FixedStepper } from '../src/core/loop';
import { DEG } from '../src/core/math';
import { type CarParams, createCarState, NEUTRAL, slipAngle, speedOf, stepCar } from '../src/core/vehicle';
import kestrel from '../src/data/cars/kestrel.json';
import mastodon from '../src/data/cars/mastodon.json';
import { atSpeed, DEFAULT_GAINS, run, sustainedDrift } from '../scripts/drivers';

const cars: CarParams[] = [kestrel, mastodon];

describe.each(cars)('$name', (p) => {
  it('acelera en línea recta sin desviarse', () => {
    const s = createCarState();
    run(s, p, 4, { steer: 0, throttle: 1, brake: 0, handbrake: false });
    expect(speedOf(s)).toBeGreaterThan(18);
    expect(Math.abs(s.y)).toBeLessThan(0.01);
  });

  it('agarra en una curva suave', () => {
    const s = atSpeed(p, 20);
    let max = 0;
    run(s, p, 3, { steer: 0.2, throttle: 0.3, brake: 0, handbrake: false }, (c) => { max = Math.max(max, Math.abs(slipAngle(c))); });
    expect(max).toBeLessThan(8 * DEG);
  });

  it('con el volante a tope y sin freno de mano no hace trompo', () => {
    const s = atSpeed(p, 20);
    let max = 0;
    run(s, p, 3, { steer: 1, throttle: 0.3, brake: 0, handbrake: false }, (c) => { max = Math.max(max, Math.abs(slipAngle(c))); });
    expect(max).toBeLessThan(20 * DEG);
  });

  it('el freno de mano inicia el derrape', () => {
    const s = atSpeed(p, 24);
    run(s, p, 0.7, { steer: 1, throttle: 0.4, brake: 0, handbrake: true });
    expect(Math.abs(slipAngle(s))).toBeGreaterThan(18 * DEG);
  });

  it('permite sostener el derrape con volante y gas, sin trompo', () => {
    const r = sustainedDrift(p, 30, 8, { ...DEFAULT_GAINS, k0: 0.55, kp: 0.04 });
    expect(r.longest).toBeGreaterThan(4);
    expect(r.maxSlip).toBeLessThan(75);
  });

  it('se recupera al soltar', () => {
    const { state } = sustainedDrift(p, 30, 2);
    run(state, p, 2, { ...NEUTRAL, throttle: 0.3 });
    expect(Math.abs(slipAngle(state))).toBeLessThan(5 * DEG);
  });

  it('frena hasta parar y puede dar marcha atrás', () => {
    const s = atSpeed(p, 25);
    run(s, p, 2.2, { steer: 0, throttle: 0, brake: 1, handbrake: false });
    expect(s.vx).toBeLessThan(5);
    run(s, p, 4, { steer: 0, throttle: 0, brake: 1, handbrake: false });
    expect(s.vx).toBeLessThan(-2);
    expect(s.vx).toBeGreaterThan(-9);
  });

  it('no produce valores inválidos con entradas caóticas', () => {
    const s = createCarState();
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let input = { ...NEUTRAL };
    for (let i = 0; i < 120 * 120; i++) {
      if (i % 30 === 0) input = { steer: rnd() * 2 - 1, throttle: rnd(), brake: rnd() > 0.8 ? rnd() : 0, handbrake: rnd() > 0.85 };
      stepCar(s, p, input, FIXED_DT);
      expect(Number.isFinite(s.x + s.y + s.heading + s.yawRate)).toBe(true);
      expect(speedOf(s)).toBeLessThan(p.topSpeed * 1.2);
    }
  });
});

describe('paso fijo', () => {
  it('da el mismo estado a 30, 60 y 120 fps', () => {
    const at = (fps: number) => {
      const s = createCarState();
      const stepper = new FixedStepper();
      let done = 0;
      for (let f = 0; f < fps * 3; f++) {
        for (let k = stepper.advance(1 / fps).steps; k > 0 && done < 360; k--, done++) {
          stepCar(s, kestrel, { steer: done > 120 ? 0.8 : 0, throttle: 1, brake: 0, handbrake: done > 200 && done < 250 }, FIXED_DT);
        }
      }
      return { done, s };
    };
    const a = at(30), b = at(60), c = at(120);
    expect(a.done).toBe(360);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });
});
