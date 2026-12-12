/** Seguimiento del coche, común a las dos versiones: qué punto se mira y cuánto se ve. */
import { clamp } from '../../core/math';

export class Rig {
  camX = 0;
  camY = 0;
  viewW = 34;
  viewH = 16;
  shakeX = 0;
  shakeY = 0;
  shakeEnabled = true;
  private lookX = 0;
  private lookY = 0;
  private zoom = 34;
  private shake = 0;
  private started = false;

  kick(strength: number): void {
    if (this.shakeEnabled) this.shake = Math.min(0.7, Math.max(this.shake, strength));
  }

  follow(x: number, y: number, vx: number, vy: number, bounds: number[], dt: number, aspect: number): void {
    const speed = Math.hypot(vx, vy);
    const k = this.started ? 1 - Math.exp(-dt * 2.6) : 1;
    this.started = true;
    this.lookX += (vx * 0.34 - this.lookX) * k;
    this.lookY += (vy * 0.22 - this.lookY) * k;
    this.zoom += (32.5 + Math.min(speed, 34) * 0.34 - this.zoom) * k * 0.6;
    this.viewH = clamp(this.zoom / aspect, 15.2, 28);
    this.viewW = this.viewH * aspect;
    const [x0, y0, x1, y1] = bounds as [number, number, number, number];
    const hw = this.viewW / 2 + 0.8, hh = this.viewH / 2 + 0.8;
    this.camX = x1 - x0 > hw * 2 ? clamp(x + this.lookX, x0 + hw, x1 - hw) : (x0 + x1) / 2;
    this.camY = y1 - y0 > hh * 2 ? clamp(y + this.lookY, y0 + hh, y1 - hh) : (y0 + y1) / 2;
    this.shake *= Math.exp(-dt * 7);
    this.shakeX = (Math.random() - 0.5) * this.shake;
    this.shakeY = (Math.random() - 0.5) * this.shake;
  }
}
