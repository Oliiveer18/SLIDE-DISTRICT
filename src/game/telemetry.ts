/** Mediciones de rendimiento, estabilidad y conducción para el informe que comparte la persona. */
import { slipAngle, speedOf, type CarState } from '../core/vehicle';

const BIN = 0.5; // ms
const BINS = 400;

export class FrameStats {
  private readonly hist = new Uint32Array(BINS);
  frames = 0;
  total = 0; // ms
  hitches = 0;
  worst = 0;

  add(ms: number): void {
    this.frames++;
    this.total += ms;
    this.worst = Math.max(this.worst, ms);
    if (ms > 50) this.hitches++;
    const b = Math.min(BINS - 1, Math.floor(ms / BIN));
    this.hist[b] = this.hist[b]! + 1;
  }

  /** Duración por debajo de la que queda la fracción q de los fotogramas. */
  percentile(q: number): number {
    let acc = 0;
    for (let i = 0; i < BINS; i++) {
      acc += this.hist[i]!;
      if (acc >= this.frames * q) return (i + 1) * BIN;
    }
    return BINS * BIN;
  }

  /** Fracción de fotogramas en 25 ms o menos (criterio de aceptación: 95 %). */
  within25(): number {
    let acc = 0;
    for (let i = 0; i < 50; i++) acc += this.hist[i]!;
    return this.frames ? acc / this.frames : 0;
  }

  get fps(): number {
    return this.total ? (this.frames * 1000) / this.total : 0;
  }

  summary() {
    return {
      fotogramas: this.frames,
      segundos: Math.round(this.total / 1000),
      fpsMedio: +this.fps.toFixed(1),
      p50ms: this.percentile(0.5),
      p95ms: this.percentile(0.95),
      p99ms: this.percentile(0.99),
      peorMs: Math.round(this.worst),
      tirones: this.hitches,
      pctHasta25ms: +(this.within25() * 100).toFixed(2),
    };
  }
}

/** Derrapes de una persona: cuántos, cuánto duran y cuándo encadena el primero. */
export class DriveStats {
  seconds = 0;
  drifts = 0;
  longest = 0;
  maxAngle = 0;
  spins = 0;
  crashes = 0;
  resets = 0;
  maxMultiplier = 1;
  firstDriftAt: number | null = null;
  firstChainAt: number | null = null;
  private current = 0;
  private side = 0;
  private lastEnd = -10;
  private lastSide = 0;
  private counted = false;
  private spinning = false;
  private crashed = false;

  update(car: CarState, impact: number, multiplier: number, dt: number): void {
    this.seconds += dt;
    const speed = speedOf(car);
    const slip = slipAngle(car);
    const angle = Math.abs(slip);
    this.maxMultiplier = Math.max(this.maxMultiplier, multiplier);
    const hard = impact > 3.2;
    if (hard && !this.crashed) this.crashes++;
    this.crashed = hard;
    const spin = speed > 8 && angle > 1.75;
    if (spin && !this.spinning) this.spins++;
    this.spinning = spin;

    const drifting = speed > 8 && angle > 0.26 && angle < 1.75;
    if (drifting && (this.side === 0 || Math.sign(slip) === this.side)) {
      this.side = Math.sign(slip);
      this.current += dt;
      this.maxAngle = Math.max(this.maxAngle, angle);
      this.longest = Math.max(this.longest, this.current);
      if (!this.counted && this.current >= 0.6) {
        this.counted = true;
        this.drifts++;
        this.firstDriftAt ??= this.seconds;
        // Encadenar: un segundo derrape en menos de 2,5 s y sin haber golpeado.
        if (this.firstChainAt === null && this.lastSide !== 0 && this.seconds - this.current - this.lastEnd < 2.5) {
          this.firstChainAt = this.seconds;
        }
      }
    } else if (this.side !== 0) {
      if (this.counted) { this.lastEnd = this.seconds; this.lastSide = this.side; }
      if (hard || spin) this.lastSide = 0;
      this.side = 0;
      this.current = 0;
      this.counted = false;
    } else if (hard || spin) {
      this.lastSide = 0;
    }
  }

  summary() {
    const r = (v: number | null) => (v === null ? null : +v.toFixed(1));
    return {
      segundos: Math.round(this.seconds),
      derrapes: this.drifts,
      primerDerrapeS: r(this.firstDriftAt),
      primerEncadenadoS: r(this.firstChainAt),
      derrapeMasLargoS: r(this.longest),
      anguloMaximo: Math.round((this.maxAngle * 180) / Math.PI),
      trompos: this.spins,
      golpes: this.crashes,
      recolocaciones: this.resets,
      multiplicadorMaximo: this.maxMultiplier,
    };
  }
}

const KEY = 'slide-district:latido';

/** Detecta cierres inesperados (Safari recargando por memoria) entre sesiones. */
export class Heartbeat {
  reloads = 0;
  private readonly started = Date.now();
  private since = 0;

  constructor() {
    try {
      const prev = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { open: boolean; reloads: number; t: number } | null;
      if (prev) this.reloads = prev.reloads + (prev.open && Date.now() - prev.t < 120_000 ? 1 : 0);
    } catch { /* almacenamiento no disponible */ }
    this.write(true);
    document.addEventListener('visibilitychange', () => this.write(!document.hidden));
    window.addEventListener('pagehide', () => this.write(false));
  }

  tick(dt: number): void {
    this.since += dt;
    if (this.since > 3) { this.since = 0; this.write(!document.hidden); }
  }

  private write(open: boolean): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ open, reloads: this.reloads, t: Date.now(), inicio: this.started }));
    } catch { /* almacenamiento no disponible */ }
  }

  reset(): void {
    this.reloads = 0;
    this.write(true);
  }
}
