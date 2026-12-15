/** Táctil (tres esquemas), mando y teclado, unificados en un CarInput. */
import { approach, clamp } from '../core/math';
import { type CarInput, NEUTRAL } from '../core/vehicle';

export type Scheme = 'deslizar' | 'botones' | 'auto';
export const SCHEMES: Record<Scheme, string> = {
  deslizar: 'Deslizar para girar',
  botones: 'Botones de giro',
  auto: 'Acelerador automático',
};

type Role = 'steer' | 'left' | 'right' | 'gas' | 'brake' | 'hand';
/** Recorrido del dedo para volante a tope: proporcional al ancho de pantalla (cómodo para el pulgar en cualquier móvil). */
const steerRange = (): number => clamp(window.innerWidth * 0.085, 64, 112);
const TOUCH_DEAD = 3; // px: el temblor del dedo parado no mueve el volante
const PAD_STICK_DEAD = 0.06;
const PAD_TRIGGER_DEAD = 0.03;

/** Zona muerta que no se nota (se reescala desde el borde) y curva suave: fino cerca del centro, directo a tope. */
const stickCurve = (v: number): number => {
  const a = Math.abs(v);
  if (a < PAD_STICK_DEAD) return 0;
  return Math.sign(v) * ((a - PAD_STICK_DEAD) / (1 - PAD_STICK_DEAD)) ** 1.3;
};
const triggerCurve = (v: number): number => (v < PAD_TRIGGER_DEAD ? 0 : ((v - PAD_TRIGGER_DEAD) / (1 - PAD_TRIGGER_DEAD)) ** 1.15);

export interface PadEvents { pause: () => void; reset: () => void; padConnected?: (name: string) => void }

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
  private padSteer = 0;
  private lastRumble = 0;

  constructor(private readonly layer: HTMLElement, private readonly events: PadEvents) {
    layer.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.source = 'tactil';
      this.touches++;
      try { layer.setPointerCapture(e.pointerId); } catch { /* puntero ya liberado */ }
      const role = this.roleAt(e.clientX, e.clientY);
      if (role === 'hand') navigator.vibrate?.(10); // un clic físico al tirar del freno de mano (Android)
      this.pointers.set(e.pointerId, { role, originX: e.clientX, x: e.clientX });
    });
    layer.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      if (p.role === 'steer') {
        // El origen acompaña al dedo si se pasa del recorrido: volver atrás responde al instante.
        const range = steerRange();
        p.originX = clamp(p.originX, p.x - range, p.x + range);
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
    window.addEventListener('gamepadconnected', (e) => {
      this.source = 'mando';
      this.events.padConnected?.(e.gamepad.id);
      this.rumble(0.4, 0.4, 180); // confirmación táctil de que el mando está listo
    });
    window.addEventListener('gamepaddisconnected', () => { this.gamepadName = ''; if (this.source === 'mando') this.source = 'tactil'; });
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

  private activePad(): Gamepad | undefined {
    return [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected) ?? undefined;
  }

  /** Vibración del mando (Chrome y Android): débil = vibración fina, fuerte = golpe grave. Safari de iPhone no la admite. */
  rumble(weak: number, strong: number, ms: number): void {
    const actuator = (this.activePad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | undefined)?.vibrationActuator;
    if (!actuator?.playEffect) return;
    const now = performance.now();
    if (now - this.lastRumble < 40) return; // no saturar al mando con órdenes
    this.lastRumble = now;
    void actuator.playEffect('dual-rumble', {
      startDelay: 0, duration: ms, weakMagnitude: clamp(weak, 0, 1), strongMagnitude: clamp(strong, 0, 1),
    }).catch(() => undefined);
  }

  private gamepad(dt: number): CarInput | null {
    const pad = this.activePad();
    if (!pad) { this.gamepadName = ''; return null; }
    this.gamepadName = pad.id;
    // Stick con zona muerta reescalada y curva; un filtro muy rápido (25 ms) quita el temblor sin notarse.
    let target = -stickCurve(pad.axes[0] ?? 0);
    if (pad.buttons[14]?.pressed) target = 1;
    if (pad.buttons[15]?.pressed) target = -1;
    const digital = !!(pad.buttons[14]?.pressed || pad.buttons[15]?.pressed);
    this.padSteer = digital ? approach(this.padSteer, target, 9, dt) : approach(this.padSteer, target, 40, dt);
    const steer = this.padSteer;
    const throttle = triggerCurve(pad.buttons[7]?.value ?? 0);
    const brake = triggerCurve(pad.buttons[6]?.value ?? 0);
    const handbrake = !!(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed || pad.buttons[5]?.pressed || pad.buttons[4]?.pressed);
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
    const pad = this.gamepad(dt);
    if (this.source === 'mando') return pad ?? NEUTRAL;

    const held = new Set<Role>();
    let drag: number | null = null;
    for (const p of this.pointers.values()) {
      if (p.role === 'steer') {
        const dx = p.originX - p.x, range = steerRange();
        const eased = Math.max(0, Math.abs(dx) - TOUCH_DEAD) / (range - TOUCH_DEAD);
        drag = Math.sign(dx) * clamp(eased, 0, 1);
      }
      else if (p.role) held.add(p.role);
    }
    const k = this.keys;
    const keySteer = (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0) - (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0);
    const digital = keySteer + (held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0);
    if (drag !== null) this.steer = approach(this.steer, Math.sign(drag) * Math.abs(drag) ** 1.15, 45, dt);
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
