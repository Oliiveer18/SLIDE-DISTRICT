/** Humo, marcas de neumático, chispas y agua pulverizada, todo gobernado por la simulación. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute,
  InstancedBufferGeometry, LineSegments, Mesh, NoColorSpace, PlaneGeometry, type Scene, ShaderMaterial, type Texture,
} from 'three';
import type { ContactInfo } from '../../core/collision';
import { clamp } from '../../core/math';
import type { Lamp } from '../../core/track';
import { bodyVelocity, type CarInput, type CarState } from '../../core/vehicle';
import type { WetMap } from '../view';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Partículas como quads instanciados tumbados (la cámara mira desde arriba). */
class Particles {
  private readonly n: number;
  private next = 0;
  private readonly pos: Float32Array;
  private readonly look: Float32Array; // tamaño, giro, alfa, variante
  private readonly color: Float32Array;
  private readonly vel: Float32Array; // vx, vy, subida, giro/s
  private readonly time: Float32Array; // edad, vida, tamaño inicial, crecimiento
  private readonly alpha0: Float32Array;
  private readonly geometry = new InstancedBufferGeometry();
  alive = 0;

  constructor(scene: Scene, map: Texture, count: number, additive: boolean, order: number) {
    this.n = count;
    this.pos = new Float32Array(count * 3);
    this.look = new Float32Array(count * 4);
    this.color = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 4);
    this.time = new Float32Array(count * 4);
    this.alpha0 = new Float32Array(count);
    const quad = new PlaneGeometry(1, 1);
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    for (const [name, array, size] of [['iPos', this.pos, 3], ['iLook', this.look, 4], ['iColor', this.color, 3]] as const) {
      const a = new InstancedBufferAttribute(array, size);
      a.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(name, a);
    }
    this.geometry.instanceCount = count;
    const mesh = new Mesh(this.geometry, new ShaderMaterial({
      uniforms: { uMap: { value: map } },
      vertexShader: `
        attribute vec3 iPos; attribute vec4 iLook; attribute vec3 iColor;
        varying vec2 vUv; varying float vAlpha; varying vec3 vColor;
        void main() {
          float c = cos(iLook.y), s = sin(iLook.y);
          vec2 q = mat2(c, s, -s, c) * position.xy * iLook.x;
          vec4 mv = viewMatrix * vec4(iPos, 1.0); // siempre de cara a la cámara
          mv.xy += q;
          vUv = (position.xy + 0.5) * 0.5 + vec2(mod(iLook.w, 2.0), floor(iLook.w / 2.0)) * 0.5;
          vAlpha = iLook.z; vColor = iColor;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uMap; varying vec2 vUv; varying float vAlpha; varying vec3 vColor;
        void main() {
          float a = texture2D(uMap, vUv).r * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor, a);
        }`,
      transparent: true, depthWrite: false, ...(additive ? { blending: AdditiveBlending } : {}),
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
  }

  emit(x: number, y: number, h: number, vx: number, vy: number, rise: number, size: number, grow: number, life: number,
    alpha: number, r: number, g: number, b: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.pos.set([x, h, -y], i * 3);
    this.vel.set([vx, vy, rise, rand(-0.9, 0.9)], i * 4);
    this.time.set([0, life, size, grow], i * 4);
    this.look.set([size, rand(0, 6.28), 0, Math.floor(rand(0, 4))], i * 4);
    this.color.set([r, g, b], i * 3);
    this.alpha0[i] = alpha;
  }

  update(dt: number, drag: number): void {
    const damp = Math.exp(-drag * dt);
    this.alive = 0;
    for (let i = 0; i < this.n; i++) {
      const t = i * 4;
      const life = this.time[t + 1]!;
      if (life <= 0) continue;
      const age = this.time[t]! + dt;
      if (age >= life) {
        this.time[t + 1] = 0;
        this.look[t + 2] = 0;
        this.look[t] = 0;
        continue;
      }
      this.alive++;
      this.time[t] = age;
      const f = age / life;
      this.vel[t] = this.vel[t]! * damp;
      this.vel[t + 1] = this.vel[t + 1]! * damp;
      this.pos[i * 3] = this.pos[i * 3]! + this.vel[t]! * dt;
      this.pos[i * 3 + 1] = Math.min(0.62, this.pos[i * 3 + 1]! + this.vel[t + 2]! * dt);
      this.pos[i * 3 + 2] = this.pos[i * 3 + 2]! - this.vel[t + 1]! * dt;
      this.look[t] = this.time[t + 2]! + this.time[t + 3]! * Math.sqrt(f);
      this.look[t + 1] = this.look[t + 1]! + this.vel[t + 3]! * dt;
      this.look[t + 2] = this.alpha0[i]! * Math.min(1, f * 9) * (1 - f) ** 1.4;
    }
    for (const name of ['iPos', 'iLook', 'iColor']) this.geometry.getAttribute(name).needsUpdate = true;
  }
}

const MARKS = 5000;

/** Marcas de goma en un búfer circular: las más antiguas desaparecen solas. */
class SkidMarks {
  private readonly pos = new Float32Array(MARKS * 4 * 3);
  private readonly data = new Float32Array(MARKS * 4 * 2); // lado (-1..1), alfa
  private readonly geometry = new BufferGeometry();
  private next = 0;
  private readonly last: ({ x: number; y: number; a: number; lx: number; ly: number; rx: number; ry: number } | null)[] = [null, null, null, null];

  constructor(scene: Scene) {
    const index = new Uint16Array(MARKS * 6);
    for (let i = 0; i < MARKS; i++) index.set([0, 2, 1, 1, 2, 3].map((k) => i * 4 + k), i * 6);
    this.geometry.setIndex(new BufferAttribute(index, 1));
    this.geometry.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('data', new BufferAttribute(this.data, 2).setUsage(DynamicDrawUsage));
    const mesh = new Mesh(this.geometry, new ShaderMaterial({
      vertexShader: `
        attribute vec2 data; varying vec2 vData;
        void main() { vData = data; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec2 vData;
        void main() {
          float e = abs(vData.x);
          float tread = 0.82 + 0.18 * step(0.3, abs(fract(vData.x * 2.3) - 0.5));
          gl_FragColor = vec4(0.012, 0.012, 0.016, vData.y * (1.0 - smoothstep(0.72, 1.0, e)) * tread);
        }`,
      transparent: true, depthWrite: false, side: 2,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
  }

  add(wheel: number, x: number, y: number, alpha: number): void {
    const prev = this.last[wheel];
    if (alpha < 0.03) { this.last[wheel] = null; return; }
    if (!prev) { this.last[wheel] = { x, y, a: alpha, lx: x, ly: y, rx: x, ry: y }; return; }
    const dx = x - prev.x, dy = y - prev.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.22) return;
    if (d > 2) { this.last[wheel] = null; return; }
    const w = 0.13;
    const nx = (-dy / d) * w, ny = (dx / d) * w;
    const fresh = prev.lx === prev.x && prev.ly === prev.y;
    const lx = x + nx, ly = y + ny, rx = x - nx, ry = y - ny;
    const i = this.next;
    this.next = (this.next + 1) % MARKS;
    this.pos.set([
      fresh ? prev.x + nx : prev.lx, 0.009, -(fresh ? prev.y + ny : prev.ly),
      fresh ? prev.x - nx : prev.rx, 0.009, -(fresh ? prev.y - ny : prev.ry),
      lx, 0.009, -ly, rx, 0.009, -ry,
    ], i * 12);
    this.data.set([-1, prev.a, 1, prev.a, -1, alpha, 1, alpha], i * 8);
    this.geometry.getAttribute('position').needsUpdate = true;
    this.geometry.getAttribute('data').needsUpdate = true;
    this.last[wheel] = { x, y, a: alpha, lx, ly, rx, ry };
  }
}

const SPARKS = 160;

class Sparks {
  private readonly pos = new Float32Array(SPARKS * 6);
  private readonly col = new Float32Array(SPARKS * 6);
  private readonly p = new Float32Array(SPARKS * 7); // x, y, h, vx, vy, vh, vida
  private readonly geometry = new BufferGeometry();
  private next = 0;

  constructor(scene: Scene) {
    this.geometry.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('color', new BufferAttribute(this.col, 3).setUsage(DynamicDrawUsage));
    const lines = new LineSegments(this.geometry, new ShaderMaterial({
      vertexShader: `attribute vec3 color; varying vec3 vC;
        void main() { vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }`,
      transparent: true, blending: AdditiveBlending, depthWrite: false,
    }));
    lines.frustumCulled = false;
    lines.renderOrder = 12;
    scene.add(lines);
  }

  burst(x: number, y: number, nx: number, ny: number, count: number, speed: number): void {
    for (let k = 0; k < count; k++) {
      const a = Math.atan2(ny, nx) + rand(-1.3, 1.3);
      const v = speed * rand(0.35, 1.1);
      this.p.set([x, y, rand(0.2, 0.6), Math.cos(a) * v, Math.sin(a) * v, rand(0, 3), rand(0.2, 0.5)], this.next * 7);
      this.next = (this.next + 1) % SPARKS;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < SPARKS; i++) {
      const o = i * 7;
      let life = this.p[o + 6]!;
      if (life <= 0) { this.col.fill(0, i * 6, i * 6 + 6); continue; }
      life -= dt;
      this.p[o + 6] = life;
      this.p[o + 5] = this.p[o + 5]! - 9.8 * dt;
      this.p[o] = this.p[o]! + this.p[o + 3]! * dt;
      this.p[o + 1] = this.p[o + 1]! + this.p[o + 4]! * dt;
      this.p[o + 2] = Math.max(0.05, this.p[o + 2]! + this.p[o + 5]! * dt);
      const x = this.p[o]!, y = this.p[o + 1]!, h = this.p[o + 2]!;
      this.pos.set([x, h, -y, x - this.p[o + 3]! * 0.035, h, -(y - this.p[o + 4]! * 0.035)], i * 6);
      const f = clamp(life * 3.5, 0, 1);
      this.col.set([f, 0.72 * f, 0.3 * f, 0.6 * f, 0.18 * f, 0], i * 6);
    }
    this.geometry.getAttribute('position').needsUpdate = true;
    this.geometry.getAttribute('color').needsUpdate = true;
  }
}

const STREAKS = 36;

/** Efecto de velocidad: trazos de agua en suspensión que pasan junto a los bordes de la pantalla. */
class Streaks {
  private readonly pos = new Float32Array(STREAKS * 6);
  private readonly col = new Float32Array(STREAKS * 6);
  private readonly p = new Float32Array(STREAKS * 3); // x, y, vida
  private readonly geometry = new BufferGeometry();

  constructor(scene: Scene) {
    this.geometry.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('color', new BufferAttribute(this.col, 3).setUsage(DynamicDrawUsage));
    const lines = new LineSegments(this.geometry, new ShaderMaterial({
      vertexShader: `attribute vec3 color; varying vec3 vC;
        void main() { vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }`,
      transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false,
    }));
    lines.frustumCulled = false;
    lines.renderOrder = 25;
    scene.add(lines);
  }

  update(car: CarState, view: { camX: number; camY: number; viewW: number; viewH: number }, dt: number): void {
    const speed = Math.hypot(car.vx, car.vy);
    const strength = clamp((speed - 17) / 17, 0, 1);
    const dx = speed > 0.1 ? car.vx / speed : 1, dy = speed > 0.1 ? car.vy / speed : 0;
    for (let i = 0; i < STREAKS; i++) {
      const o = i * 3;
      let life = this.p[o + 2]! - dt * 2.4;
      if (life <= 0 && strength > 0 && Math.random() < strength) {
        // Solo en la periferia: el centro (el coche y la curva) queda limpio.
        const a = rand(0, Math.PI * 2), r = rand(0.55, 0.98);
        this.p[o] = view.camX + Math.cos(a) * r * view.viewW / 2;
        this.p[o + 1] = view.camY + Math.sin(a) * r * view.viewH / 2;
        life = rand(0.5, 1);
      }
      this.p[o + 2] = Math.max(0, life);
      const x = this.p[o]!, y = this.p[o + 1]!;
      const length = 0.6 + speed * 0.05;
      this.pos.set([x, 1.8, -y, x - dx * length, 1.8, -(y - dy * length)], i * 6);
      const f = Math.sin(Math.PI * Math.max(0, life)) * strength * 0.3;
      this.col.set([f * 0.75, f * 0.85, f, 0, 0, 0], i * 6);
    }
    this.geometry.getAttribute('position').needsUpdate = true;
    this.geometry.getAttribute('color').needsUpdate = true;
  }
}

/** Posiciones de las ruedas respecto al centro: [adelante, izquierda]. */
const WHEELS = [[1.15, 0.87], [1.15, -0.87], [-1.3, 0.89], [-1.3, -0.89]] as const;

export class Effects {
  private readonly smoke: Particles;
  private readonly spray: Particles;
  private readonly marks: SkidMarks;
  private readonly sparks: Sparks;
  private readonly carry = [0, 0, 0, 0];
  private readonly lampColors: Color[];
  /** 1 = todo; 0 = sin humo (para comparar coste). */
  density = 1;

  private readonly streaks: Streaks;
  /** Con cámaras de persecución, las estelas de velocidad se reparten alrededor del coche y no en los bordes de un plano cenital. */
  streakView: { camX: number; camY: number; viewW: number; viewH: number } | null = null;

  /** smokeOrder: en la versión A el humo va por debajo del sprite del coche; en la B manda la profundidad. */
  constructor(scene: Scene, smokeMap: Texture, private readonly lamps: Lamp[], private readonly wet: WetMap, smokeOrder: number) {
    this.marks = new SkidMarks(scene);
    this.smoke = new Particles(scene, smokeMap, 520, false, smokeOrder);
    this.spray = new Particles(scene, smokeMap, 160, true, smokeOrder + 0.5);
    this.sparks = new Sparks(scene);
    this.streaks = new Streaks(scene);
    this.lampColors = lamps.map((l) => new Color().setStyle(l.color, NoColorSpace));
  }

  get particles(): number {
    return this.smoke.alive + this.spray.alive;
  }

  /** Luz que recibe el humo en un punto: ambiente azulado más las farolas cercanas. */
  private lightAt(x: number, y: number): [number, number, number] {
    let r = 0.30, g = 0.33, b = 0.41;
    for (let i = 0; i < this.lamps.length; i++) {
      const l = this.lamps[i]!;
      const d2 = (l.x - x) ** 2 + (l.y - y) ** 2;
      if (d2 > 160) continue;
      const k = (1 - d2 / 160) * l.power * 0.5;
      const c = this.lampColors[i]!;
      r += c.r * k; g += c.g * k; b += c.b * k;
    }
    return [Math.min(r, 0.95), Math.min(g, 0.9), Math.min(b, 0.92)];
  }

  update(car: CarState, input: CarInput, contact: ContactInfo, dt: number, view: { camX: number; camY: number; viewW: number; viewH: number }): void {
    const { u, v } = bodyVelocity(car);
    const speed = Math.hypot(u, v);
    const slip = speed > 2 ? Math.abs(Math.atan2(v, Math.abs(u))) : 0;
    const drift = clamp((slip - 0.16) / 0.4, 0, 1) * clamp((speed - 4) / 8, 0, 1);
    const burnout = input.throttle > 0.7 && u < 9 && u > -0.5 && speed < 9 ? 0.55 * (1 - speed / 9) : 0;
    const hand = input.handbrake && speed > 5 ? 0.6 : 0;
    const braking = input.brake > 0.6 && u > 14 ? 0.3 : 0;
    const c = Math.cos(car.heading), s = Math.sin(car.heading);

    WHEELS.forEach(([f, side], i) => {
      const x = car.x + c * f - s * side, y = car.y + s * f + c * side;
      const rear = i >= 2;
      const amount = rear ? Math.max(drift, burnout, hand) : Math.max(drift * 0.45, braking);
      const wet = this.wet.at(x, y);
      this.marks.add(i, x, y, amount > 0.08 ? Math.min(0.72, amount * 0.9) * (1 - wet * 0.55) : 0);

      this.carry[i] = this.carry[i]! + dt * (rear ? 62 : 10) * amount * (amount > 0.1 ? 1 : 0) * (1 - wet * 0.7) * this.density;
      while (this.carry[i]! >= 1) {
        this.carry[i] = this.carry[i]! - 1;
        let [r, g, b] = this.lightAt(x, y);
        if (rear && (input.handbrake || input.brake > 0.1)) r = Math.min(1, r + 0.18);
        this.smoke.emit(x + rand(-.2, .2), y + rand(-.2, .2), rand(0.2, 0.4),
          car.vx * 0.22 + rand(-1.2, 1.2), car.vy * 0.22 + rand(-1.2, 1.2), rand(0.1, 0.35),
          rand(0.8, 1.3), rand(2.4, 4.4) * (0.6 + amount * 0.5), rand(1.1, 2.3), rand(0.34, 0.54) * (0.55 + amount * 0.45), r * 1.06, g * 1.06, b * 1.06);
      }
      // Agua que levantan las ruedas al pisar un charco.
      if (wet > 0.6 && speed > 6 && Math.random() < dt * speed * 2.2 * this.density) {
        const [r, g, b] = this.lightAt(x, y);
        this.spray.emit(x, y, 0.18, car.vx * 0.35 + rand(-2, 2), car.vy * 0.35 + rand(-2, 2), rand(0.2, 0.8),
          0.35, rand(0.7, 1.4), rand(0.25, 0.5), 0.5, r * 0.55, g * 0.7, b * 0.85);
      }
    });

    if (contact.impact > 1.2) this.sparks.burst(contact.x, contact.y, contact.nx, contact.ny, Math.min(34, Math.round(contact.impact * 3)), 4 + contact.impact);
    else if (contact.clearance === 0 && contact.slide > 7 && Math.random() < dt * 40) {
      this.sparks.burst(contact.x, contact.y, contact.nx, contact.ny, 2, contact.slide * 0.45);
    }
    this.smoke.update(dt, 1.6);
    this.spray.update(dt, 2.6);
    this.sparks.update(dt);
    this.streaks.update(car, this.streakView ?? view, dt);
  }
}
