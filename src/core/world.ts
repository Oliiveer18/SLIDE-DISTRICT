/** Un paso completo de juego sin dibujo: coche, barreras y puntuación. */
import { collide, type ContactInfo } from './collision';
import { DriftScorer } from './scoring';
import type { Track } from './track';
import { type CarInput, type CarParams, type CarState, createCarState, slipAngle, speedOf, stepCar } from './vehicle';

export const CRASH_SPEED = 9; // m/s normales (32 km/h de frente contra la barrera): rozar o tocar no rompe la cadena, solo un golpe fuerte

export class World {
  car: CarState;
  scorer = new DriftScorer();
  contact: ContactInfo = { impact: 0, x: 0, y: 0, nx: 0, ny: 0, slide: 0, clearance: 10 };

  constructor(readonly track: Track, readonly params: CarParams) {
    this.car = this.spawn();
  }

  private spawn(): CarState {
    const s = this.track.data.start;
    return createCarState(s.x, s.y, s.heading);
  }

  /** Devuelve el coche a la trazada más cercana, parado y mirando en el sentido de la marcha. */
  recover(): void {
    const c = this.track.data.center;
    const i = this.track.nearestCenter(this.car.x, this.car.y);
    const a = c[i]!, b = c[(i + 1) % c.length]!;
    this.car = createCarState(a[0], a[1], Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!));
    this.scorer.pending = 0;
    this.scorer.multiplier = 1;
  }

  step(input: CarInput, dt: number): ContactInfo {
    stepCar(this.car, this.params, input, dt);
    this.contact = collide(this.car, this.params, this.track);
    this.scorer.update({
      x: this.car.x,
      y: this.car.y,
      speed: speedOf(this.car),
      slip: slipAngle(this.car),
      wallDistance: this.contact.clearance,
      crashed: this.contact.impact > CRASH_SPEED,
    }, dt);
    return this.contact;
  }
}
