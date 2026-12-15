/** Marcador en pantalla. Solo toca el DOM cuando cambia algo. */
import { clamp } from '../core/math';
import type { DriftScorer } from '../core/scoring';

export class Hud {
  private readonly cache = new Map<string, string>();
  private readonly combo = document.getElementById('combo')!;
  private shownBanked = 0;
  private lastPending = 0;
  private lastBanked = 0;
  private lastMultiplier = 1;
  private lostFor = 0;
  private lastWidth = '';
  private readonly angleBar = document.getElementById('angleBar')!;

  private text(id: string, value: string): void {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    document.getElementById(id)!.textContent = value;
  }

  update(scorer: DriftScorer, speed: number, slip: number, dt: number): void {
    this.shownBanked += (scorer.banked - this.shownBanked) * Math.min(1, dt * 7);
    if (Math.abs(scorer.banked - this.shownBanked) < 1) this.shownBanked = scorer.banked;
    this.text('banked', Math.round(this.shownBanked).toLocaleString('es-ES'));
    this.text('speed', String(Math.round(speed * 3.6)));

    const pending = Math.round(scorer.pending);
    if (this.lastPending > 50 && pending === 0 && scorer.banked === this.lastBanked) {
      this.lostFor = 0.5;
      this.combo.classList.add('lost');
    }
    this.lostFor -= dt;
    if (this.lostFor <= 0) this.combo.classList.remove('lost');
    this.combo.classList.toggle('on', pending > 0);
    this.lastPending = pending;
    this.lastBanked = scorer.banked;
    if (pending === 0) return;
    this.text('pending', pending.toLocaleString('es-ES'));
    this.text('multiplier', `×${scorer.multiplier.toLocaleString('es-ES')}`);
    if (scorer.multiplier > this.lastMultiplier) {
      const el = document.getElementById('multiplier')!;
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
    }
    this.lastMultiplier = scorer.multiplier;
    const degrees = speed > 2 ? Math.min(90, Math.round((Math.abs(slip) * 180) / Math.PI)) : 0;
    this.text('angleText', `${degrees}°`);
    const width = `${clamp(degrees / 70, 0, 1) * 100}%`;
    if (width !== this.lastWidth) { this.lastWidth = width; this.angleBar.style.width = width; }
  }
}
