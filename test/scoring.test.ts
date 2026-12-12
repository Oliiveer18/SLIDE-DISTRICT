import { describe, expect, it } from 'vitest';
import { DEG } from '../src/core/math';
import { DriftScorer, type DriveSample } from '../src/core/scoring';

const DT = 1 / 60;
const play = (sc: DriftScorer, seconds: number, at: (t: number) => DriveSample) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) sc.update(at(i * DT), DT);
};
const total = (sc: DriftScorer) => sc.banked + sc.pending;
const straight = (slipDeg: (t: number) => number, x0 = 0) => (t: number): DriveSample => ({ x: x0 + t * 20, y: 0, speed: 20, slip: slipDeg(t) * DEG });
const donut = (t: number): DriveSample => {
  const w = 12 / 8; // 12 m/s en un círculo de 8 m de radio
  return { x: 8 * Math.cos(w * t), y: 8 * Math.sin(w * t), speed: 12, slip: 40 * DEG };
};

describe('puntuación', () => {
  it('un donut deja de sumar tras las dos primeras vueltas', () => {
    const sc = new DriftScorer();
    play(sc, 10, donut);
    const early = total(sc);
    play(sc, 30, (t) => donut(t + 10));
    expect(total(sc) - early).toBeLessThan(early * 0.1);
  });

  it('serpentear rápido no cuenta como transiciones', () => {
    const sc = new DriftScorer();
    play(sc, 10, straight((t) => (Math.floor(t / 0.25) % 2 ? 25 : -25)));
    expect(sc.transitions).toBe(0);
  });

  it('encadenar derrapes largos sube el multiplicador y puntúa más que serpentear', () => {
    const chain = new DriftScorer();
    play(chain, 10, straight((t) => (Math.floor(t / 1.6) % 2 ? 35 : -35)));
    const wiggle = new DriftScorer();
    play(wiggle, 10, straight((t) => (Math.floor(t / 0.25) % 2 ? 35 : -35)));
    expect(chain.transitions).toBeGreaterThanOrEqual(5);
    expect(total(chain)).toBeGreaterThan(total(wiggle) * 2);
  });

  it('un golpe pierde lo no cobrado', () => {
    const sc = new DriftScorer();
    play(sc, 3, straight(() => 30));
    expect(sc.pending).toBeGreaterThan(0);
    sc.update({ x: 60, y: 0, speed: 20, slip: 30 * DEG, crashed: true }, DT);
    expect(sc.pending).toBe(0);
    expect(sc.banked).toBe(0);
    expect(sc.multiplier).toBe(1);
  });

  it('cobra al terminar el derrape limpio', () => {
    const sc = new DriftScorer();
    play(sc, 3, straight(() => 30));
    play(sc, 2, straight(() => 0, 60));
    expect(sc.banked).toBeGreaterThan(0);
    expect(sc.pending).toBe(0);
  });

  it('rozar un muro vale más', () => {
    const run = (wallDistance: number) => {
      const sc = new DriftScorer();
      play(sc, 2, (t) => ({ ...straight(() => 30)(t), wallDistance }));
      return sc.pending;
    };
    expect(run(0.3)).toBeGreaterThan(run(5) * 1.5);
  });
});
