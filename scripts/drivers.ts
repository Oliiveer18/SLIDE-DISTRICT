/** Conductores sintéticos para probar el modelo sin interfaz. */
import { FIXED_DT } from '../src/core/loop';
import { clamp, DEG } from '../src/core/math';
import { type CarInput, type CarParams, type CarState, createCarState, slipAngle, speedOf, stepCar } from '../src/core/vehicle';

export function run(s: CarState, p: CarParams, seconds: number, input: CarInput | ((t: number, s: CarState) => CarInput), each?: (s: CarState, t: number) => void): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) {
    const t = i * FIXED_DT;
    stepCar(s, p, typeof input === 'function' ? input(t, s) : input, FIXED_DT);
    each?.(s, t);
  }
}

export const atSpeed = (p: CarParams, metersPerSecond: number): CarState => {
  const s = createCarState();
  s.vx = metersPerSecond;
  return s;
};

/** Entra con volante + freno de mano y después intenta mantener el ángulo objetivo (a izquierdas). */
export const DEFAULT_GAINS = { k0: 0, kp: 0.02, kd: 0.01, tb: 0.75, kt: 0 };

export function sustainedDrift(p: CarParams, targetDeg = 30, seconds = 8, g = DEFAULT_GAINS) {
  const s = atSpeed(p, 24);
  run(s, p, 0.45, { steer: 1, throttle: 0.4, brake: 0, handbrake: true });
  let inWindow = 0, longest = 0, maxSlip = 0, sumSpeed = 0, sumSlip = 0, n = 0;
  // El conductor anticipa (mira lo rápido que cambia el ángulo), como hace una persona.
  let prev = -slipAngle(s) / DEG;
  run(s, p, seconds, (_t, c) => {
    const slip = -slipAngle(c) / DEG; // positivo en un derrape a izquierdas
    const rate = (slip - prev) / FIXED_DT;
    prev = slip;
    const error = targetDeg - slip;
    return { steer: clamp(g.k0 + error * g.kp - rate * g.kd, -1, 1), throttle: clamp(g.tb + error * g.kt, 0.2, 1), brake: 0, handbrake: false };
  }, (c) => {
    const slip = Math.abs(slipAngle(c)) / DEG;
    maxSlip = Math.max(maxSlip, slip);
    sumSpeed += speedOf(c); sumSlip += slip; n++;
    inWindow = slip >= 15 && slip <= 60 && speedOf(c) > 8 ? inWindow + FIXED_DT : 0;
    longest = Math.max(longest, inWindow);
  });
  return { longest, maxSlip, avgSpeed: sumSpeed / n, avgSlip: sumSlip / n, state: s };
}
