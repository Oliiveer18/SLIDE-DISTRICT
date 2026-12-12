import { describe, expect, it } from 'vitest';
import { DriveStats, FrameStats } from '../src/game/telemetry';
import { createCarState } from '../src/core/vehicle';

const sliding = (side: number) => {
  const s = createCarState();
  s.vx = 15;
  s.vy = 8 * side;
  return s;
};

describe('medidor', () => {
  it('calcula percentiles y el porcentaje dentro de 25 ms', () => {
    const f = new FrameStats();
    for (let i = 0; i < 90; i++) f.add(16.6);
    for (let i = 0; i < 10; i++) f.add(60);
    expect(f.percentile(0.5)).toBeLessThanOrEqual(17);
    expect(f.percentile(0.95)).toBeGreaterThanOrEqual(60);
    expect(f.within25()).toBeCloseTo(0.9);
    expect(f.hitches).toBe(10);
  });

  it('cuenta dos derrapes encadenados y no los separados por una pausa larga', () => {
    const run = (gap: number) => {
      const d = new DriveStats();
      const step = (s: ReturnType<typeof createCarState>, secs: number) => {
        for (let t = 0; t < secs; t += 1 / 120) d.update(s, 0, 1, 1 / 120);
      };
      step(sliding(1), 1);
      const straight = createCarState();
      straight.vx = 15;
      step(straight, gap);
      step(sliding(-1), 1);
      return d;
    };
    expect(run(0.5).drifts).toBe(2);
    expect(run(0.5).firstChainAt).not.toBeNull();
    expect(run(4).firstChainAt).toBeNull();
  });
});
