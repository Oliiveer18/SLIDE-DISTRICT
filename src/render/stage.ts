/** Renderer, cámara cenital y calidad adaptable. Juego (x, y) → escena (x, altura, -y). */
import { ACESFilmicToneMapping, OrthographicCamera, Scene, WebGLRenderer } from 'three';
import { clamp } from '../core/math';

export const QUALITY = [2, 1.6, 1.3] as const;

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-20, 20, 10, -10, 1, 200);
  quality = 0;
  viewW = 40;
  viewH = 18;
  camX = 0;
  camY = 0;
  private lookX = 0;
  private lookY = 0;
  private zoom = 34;
  private shake = 0;
  private started = false;
  shakeEnabled = true;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.camera.rotation.x = -Math.PI / 2;
    this.resize();
  }

  get pixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, QUALITY[this.quality]!);
  }

  resize(): void {
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  setQuality(level: number): void {
    this.quality = clamp(level, 0, QUALITY.length - 1);
    this.resize();
  }

  kick(strength: number): void {
    if (this.shakeEnabled) this.shake = Math.min(0.7, Math.max(this.shake, strength));
  }

  follow(x: number, y: number, vx: number, vy: number, bounds: number[], dt: number): void {
    const speed = Math.hypot(vx, vy);
    const k = this.started ? 1 - Math.exp(-dt * 2.6) : 1;
    this.started = true;
    this.lookX += (vx * 0.34 - this.lookX) * k;
    this.lookY += (vy * 0.22 - this.lookY) * k;
    this.zoom += (32.5 + Math.min(speed, 34) * 0.34 - this.zoom) * k * 0.6;
    const aspect = window.innerWidth / window.innerHeight;
    this.viewH = clamp(this.zoom / aspect, 15.2, 28);
    this.viewW = this.viewH * aspect;
    const [x0, y0, x1, y1] = bounds as [number, number, number, number];
    const hw = this.viewW / 2 + 0.8, hh = this.viewH / 2 + 0.8;
    this.camX = x1 - x0 > hw * 2 ? clamp(x + this.lookX, x0 + hw, x1 - hw) : (x0 + x1) / 2;
    this.camY = y1 - y0 > hh * 2 ? clamp(y + this.lookY, y0 + hh, y1 - hh) : (y0 + y1) / 2;
    this.shake *= Math.exp(-dt * 7);
    const sx = (Math.random() - 0.5) * this.shake, sy = (Math.random() - 0.5) * this.shake;
    const c = this.camera;
    c.left = -this.viewW / 2;
    c.right = this.viewW / 2;
    c.top = this.viewH / 2;
    c.bottom = -this.viewH / 2;
    c.position.set(this.camX + sx, 60, -this.camY + sy);
    c.updateProjectionMatrix();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
