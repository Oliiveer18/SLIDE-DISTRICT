/** Táctil (tres esquemas), mando y teclado, unificados en un CarInput. */
import { approach, clamp } from '../core/math';
import { type CarInput, NEUTRAL } from '../core/vehicle';

export type Scheme = 'deslizar' | 'botones' | 'auto';
export const SCHEMES: Record<Scheme, string> = {
  deslizar: 'A · Deslizar para girar',
  botones: 'B · Botones de giro',
  auto: 'C · Acelerador automático',
};

type Role = 'steer' | 'left' | 'right' | 'gas' | 'brake' | 'hand';
const STEER_RANGE = 72; // px de deslizamiento para volante a tope

export interface PadEvents { pause: () => void; reset: () => void }

export class Input {
  scheme: Scheme = 'deslizar';
  /** Última fuente usada: decide si se ocultan los controles táctiles. */
  source: 'tactil' | 'mando' | 'teclado' = 'tactil';
  gamepadName = '';
  touches = 0;
  private readonly pointers = new Map<number, { role: Role | null; originX: number; x: number }>();
  private readonly keys = new Set<string>();
  private steer = 0;
  private throttle = 0;
  private prevPause = false;
  private prevReset = false;

  constructor(private readonly layer: HTMLElement, private readonly events: PadEvents) {
    layer.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.source = 'tactil';
      this.touches++;
      try { layer.setPointerCapture(e.pointerId); } catch { /* puntero ya liberado */ }
      this.pointers.set(e.pointerId, { role: this.roleAt(e.clientX, e.clientY), originX: e.clientX, x: e.clientX });
    });
    layer.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      if (p.role === 'steer') {
        // El origen acompaña al dedo si se pasa del recorrido: volver atrás responde al instante.
        p.originX = clamp(p.originX, p.x - STEER_RANGE, p.x + STEER_RANGE);
      } else {
        const role = this.roleAt(e.clientX, e.clientY);
        if (role && role !== 'steer') p.role = role; // permite rodar el pulgar entre pedales
      }
    });
    const up = (e: PointerEvent) => this.pointers.delete(e.pointerId);
    layer.addEventListener('pointerup', up);
    layer.addEventListener('pointercancel', up);
    layer.addEventListener('lostpointercapture', up);
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      this.source = 'teclado';
      if (e.code === 'Escape' || e.code === 'KeyP') events.pause();
      if (e.code === 'KeyR') events.reset();
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clear());
  }

  clear(): void {
    this.pointers.clear();
    this.keys.clear();
  }

  private roleAt(x: number, y: number): Role | null {
    for (const el of this.layer.querySelectorAll<HTMLElement>('[data-role]')) {
      if (el.offsetParent === null) continue;
      const r = el.getBoundingClientRect();
      const slack = 8;
      if (x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack) return el.dataset.role as Role;
    }
    return this.scheme !== 'botones' && x < window.innerWidth * 0.5 ? 'steer' : null;
  }

  private gamepad(): CarInput | null {
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected);
    if (!pad) { this.gamepadName = ''; return null; }
    this.gamepadName = pad.id;
    const axis = pad.axes[0] ?? 0;
    const dead = 0.08;
    const x = Math.abs(axis) < dead ? 0 : (Math.sign(axis) * (Math.abs(axis) - dead)) / (1 - dead);
    let steer = -Math.sign(x) * Math.abs(x) ** 1.35;
    if (pad.buttons[14]?.pressed) steer = 1;
    if (pad.buttons[15]?.pressed) steer = -1;
    const throttle = pad.buttons[7]?.value ?? 0;
    const brake = pad.buttons[6]?.value ?? 0;
    const handbrake = !!(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed || pad.buttons[5]?.pressed);
    const pause = !!pad.buttons[9]?.pressed;
    const reset = !!pad.buttons[3]?.pressed;
    if (pause && !this.prevPause) this.events.pause();
    if (reset && !this.prevReset) this.events.reset();
    this.prevPause = pause;
    this.prevReset = reset;
    if (Math.abs(steer) > 0.1 || throttle > 0.1 || brake > 0.1 || handbrake) this.source = 'mando';
    return { steer, throttle, brake, handbrake };
  }

  read(dt: number): CarInput {
    const pad = this.gamepad();
    if (this.source === 'mando') return pad ?? NEUTRAL;

    const held = new Set<Role>();
    let drag: number | null = null;
    for (const p of this.pointers.values()) {
      if (p.role === 'steer') drag = clamp((p.originX - p.x) / STEER_RANGE, -1, 1);
      else if (p.role) held.add(p.role);
    }
    const k = this.keys;
    const keySteer = (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0) - (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0);
    const digital = keySteer + (held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0);
    if (drag !== null) this.steer = Math.sign(drag) * Math.abs(drag) ** 1.15;
    else this.steer = approach(this.steer, clamp(digital, -1, 1), digital === 0 ? 14 : 8, dt);

    const brake = held.has('brake') || k.has('ArrowDown') || k.has('KeyS') ? 1 : 0;
    const auto = this.source === 'tactil' && this.scheme === 'auto';
    const gas = auto ? (brake ? 0 : 1) : held.has('gas') || k.has('ArrowUp') || k.has('KeyW') ? 1 : 0;
    this.throttle = approach(this.throttle, gas, 16, dt);
    return { steer: this.steer, throttle: this.throttle, brake, handbrake: held.has('hand') || k.has('Space') };
  }

  /** Para dibujar el indicador del dedo que gira. */
  knob(): { origin: number; x: number } | null {
    for (const p of this.pointers.values()) if (p.role === 'steer') return { origin: p.originX, x: p.x };
    return null;
  }

  isHeld(role: string): boolean {
    for (const p of this.pointers.values()) if (p.role === role) return true;
    return false;
  }
}
