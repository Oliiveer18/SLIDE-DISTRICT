/**
 * Puntuación de derrape con defensas contra trucos:
 *  - frescura del terreno: repetir la misma zona en poco tiempo (donuts) deja de puntuar;
 *  - una transición solo cuenta si el derrape anterior fue real (tiempo, ángulo y metros);
 *  - golpe o trompo pierden lo no cobrado.
 */
import { clamp, DEG } from './math';

export const SCORING = {
  minSlip: 10 * DEG,
  spinSlip: 115 * DEG,
  minSpeed: 6, // m/s
  cellSize: 4, // m
  cellMemory: 20, // s; una vuelta de circuito tarda más, un donut mucho menos
  freshness: [1, 0.25, 0],
  grace: 1.6, // s sin derrapar antes de cobrar
  transition: { minTime: 0.45, minPeak: 16 * DEG, minDistance: 7 },
  metersPerStep: 40,
  maxMultiplier: 8,
  basePerSecond: 140,
  nearDistance: 1.5, // m
} as const;

export interface DriveSample {
  x: number;
  y: number;
  speed: number; // m/s
  slip: number; // rad con signo
  wallDistance?: number; // m al obstáculo más cercano
  crashed?: boolean;
}

export class DriftScorer {
  banked = 0;
  pending = 0;
  multiplier = 1;
  transitions = 0;

  private time = 0;
  private idle = 0;
  private side = 0;
  private sideTime = 0;
  private sidePeak = 0;
  private sideMeters = 0;
  private stepMeters = 0;
  private cell = '';
  private fresh = 1;
  private readonly visits = new Map<string, { count: number; last: number }>();

  update(s: DriveSample, dt: number): void {
    this.time += dt;
    this.trackCell(s.x, s.y);
    const angle = Math.abs(s.slip);
    if (s.crashed || (angle > SCORING.spinSlip && s.speed >= SCORING.minSpeed)) {
      this.breakChain();
      return;
    }
    if (angle < SCORING.minSlip || s.speed < SCORING.minSpeed) {
      if (this.pending > 0 && (this.idle += dt) >= SCORING.grace) this.bank();
      return;
    }
    this.idle = 0;
    this.trackSide(Math.sign(s.slip));
    const meters = s.speed * dt * this.fresh;
    this.sideTime += dt;
    this.sideMeters += meters;
    this.sidePeak = Math.max(this.sidePeak, angle);
    this.stepMeters += meters;
    if (this.stepMeters >= SCORING.metersPerStep) {
      this.stepMeters -= SCORING.metersPerStep;
      this.raise(0.5);
    }
    const angleFactor = clamp((angle - SCORING.minSlip) / (35 * DEG), 0.15, 1);
    const speedFactor = clamp(s.speed / 25, 0.3, 1.5);
    const near = s.wallDistance === undefined ? 0 : clamp(1 - s.wallDistance / SCORING.nearDistance, 0, 1);
    this.pending += SCORING.basePerSecond * angleFactor * speedFactor * (1 + near) * this.fresh * this.multiplier * dt;
  }

  bank(): void {
    this.banked += Math.round(this.pending);
    this.reset();
  }

  private breakChain(): void {
    this.reset();
  }

  private reset(): void {
    this.pending = 0;
    this.multiplier = 1;
    this.idle = 0;
    this.side = 0;
    this.stepMeters = 0;
  }

  /** Puntos extra al instante (pasar rozando al tráfico): entran en la cadena y la mantienen viva. */
  bonus(points: number): void {
    this.pending += points * this.multiplier;
    this.idle = 0;
    this.raise(0.5);
  }

  private raise(by: number): void {
    this.multiplier = Math.min(SCORING.maxMultiplier, this.multiplier + by);
  }

  private trackSide(side: number): void {
    if (side === this.side) return;
    const t = SCORING.transition;
    if (this.side !== 0 && this.sideTime >= t.minTime && this.sidePeak >= t.minPeak && this.sideMeters >= t.minDistance) {
      this.transitions++;
      this.raise(1);
    }
    this.side = side;
    this.sideTime = 0;
    this.sidePeak = 0;
    this.sideMeters = 0;
  }

  private trackCell(x: number, y: number): void {
    const key = `${Math.floor(x / SCORING.cellSize)},${Math.floor(y / SCORING.cellSize)}`;
    if (key === this.cell) return;
    this.cell = key;
    const seen = this.visits.get(key);
    const count = seen && this.time - seen.last < SCORING.cellMemory ? seen.count + 1 : 0;
    this.visits.set(key, { count, last: this.time });
    this.fresh = SCORING.freshness[Math.min(count, SCORING.freshness.length - 1)] ?? 0;
  }
}
