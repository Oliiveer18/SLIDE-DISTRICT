/**
 * Conductor automático para las pruebas de estabilidad y de rendimiento. No sustituye a una persona:
 * sigue la línea central y provoca derrapes en las curvas para generar el peor caso de efectos.
 */
import { clamp } from './math';
import type { Track } from './track';
import { type CarInput, type CarState, slipAngle, speedOf } from './vehicle';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export const PILOT = {
  lookBase: 12.1, lookSpeed: 0.24, kErr: 2.4, kSlip: 0.32, kYaw: 0.16,
  vTight: 5.2, vMid: 11.8, vFast: 21.5, flickTime: 0.29, flickBend: 0.93, flickSpeed: 4.6, driftThrottle: 0.8,
};

export class Autopilot {
  constructor(private readonly k: typeof PILOT = PILOT) {}

  private stuck = 0;
  private reversing = 0;
  private flick = 0;
  private cooldown = 0;

  input(car: CarState, track: Track, dt: number): CarInput {
    const c = track.data.center;
    const n = c.length;
    const i = track.nearestCenter(car.x, car.y);
    const spacing = track.data.length / n;
    const at = (meters: number): number[] => c[(i + Math.round(meters / spacing)) % n]!;
    const headingAt = (meters: number): number => {
      const a = at(meters), b = at(meters + 3);
      return Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!);
    };
    const speed = speedOf(car);

    if (this.reversing > 0) {
      this.reversing -= dt;
      const err = wrap(headingAt(4) - car.heading);
      return { steer: clamp(-err * 2, -1, 1), throttle: 0, brake: 1, handbrake: false };
    }
    this.stuck = speed < 1.5 ? this.stuck + dt : 0;
    if (this.stuck > 1.2) { this.stuck = 0; this.reversing = 1.1; }

    const look = this.k.lookBase + speed * this.k.lookSpeed;
    const target = at(look);
    const course = speed > 3 ? Math.atan2(car.vy, car.vx) : car.heading;
    const err = wrap(Math.atan2(target[1]! - car.y, target[0]! - car.x) - course);
    const slip = slipAngle(car);
    let steer = clamp(err * this.k.kErr - slip * this.k.kSlip - car.yawRate * this.k.kYaw, -1, 1);

    const bend = Math.abs(wrap(headingAt(9 + speed * 0.5) - headingAt(0)));
    const limit = bend > 1.1 ? this.k.vTight : bend > 0.6 ? this.k.vMid : this.k.vFast;
    let throttle = speed < limit ? (Math.abs(slip) > 0.2 ? this.k.driftThrottle : 1) : speed < limit + 2 ? 0.55 : 0;
    const brake = speed > limit + 5 ? 0.7 : 0;
    let handbrake = false;

    this.cooldown -= dt;
    if (bend > this.k.flickBend && speed > this.k.flickSpeed && Math.abs(slip) < 0.1 && this.cooldown <= 0) {
      this.flick = this.k.flickTime;
      this.cooldown = 2.2;
    }
    if (this.flick > 0) {
      this.flick -= dt;
      handbrake = true;
      throttle = 0.6;
      steer = Math.sign(wrap(headingAt(12) - headingAt(0))) || steer;
    }
    return { steer, throttle, brake, handbrake };
  }
}
