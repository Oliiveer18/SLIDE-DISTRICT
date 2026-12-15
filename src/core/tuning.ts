/** Garaje: piezas con niveles que modifican los parámetros del coche. Sin DOM: se prueba en Node. */
import { type CarParams, createCarState, speedOf, stepCar } from './vehicle';

export type PartId = 'motor' | 'neumaticos' | 'suspension' | 'frenos' | 'diferencial' | 'peso';

export interface Part {
  id: PartId;
  name: string;
  /** Qué hace y qué cuesta (frase corta para el garaje). */
  note: string;
  /** Precio de cada nivel (1..3), en puntos. */
  prices: [number, number, number];
  apply(p: CarParams, level: number): void;
}

const scale = (p: CarParams, k: keyof CarParams, f: number) => { (p[k] as number) *= f; };

export const PARTS: Part[] = [
  {
    id: 'motor', name: 'Motor', note: 'Más empuje y más velocidad punta.', prices: [1800, 4800, 11000],
    apply: (p, l) => { scale(p, 'engineForce', [1, 1.08, 1.17, 1.28][l]!); scale(p, 'topSpeed', [1, 1.03, 1.06, 1.1][l]!); },
  },
  {
    id: 'neumaticos', name: 'Neumáticos', note: 'Más agarre en curva. Cuesta soltar el coche de atrás.', prices: [1200, 3200, 7500],
    apply: (p, l) => { const f = [1, 1.04, 1.08, 1.12][l]!; scale(p, 'muFront', f); scale(p, 'muRear', f); },
  },
  {
    id: 'suspension', name: 'Suspensión', note: 'Más estable: el coche se asienta antes tras un cambio de apoyo y el volante responde más rápido.', prices: [1200, 3200, 7500],
    apply: (p, l) => { scale(p, 'spinDamping', [1, 1.15, 1.3, 1.45][l]!); scale(p, 'steerRate', [1, 1.05, 1.1, 1.15][l]!); },
  },
  {
    id: 'frenos', name: 'Frenos', note: 'Frenadas más cortas para entrar más tarde en la curva.', prices: [900, 2400, 5600],
    apply: (p, l) => { scale(p, 'brakeForce', [1, 1.15, 1.3, 1.5][l]!); },
  },
  {
    id: 'diferencial', name: 'Diferencial', note: 'Autoblocante: con gas, el coche sostiene mejor el derrape.', prices: [1100, 2900, 6800],
    apply: (p, l) => { p.driftGripLoss += [0, 0.06, 0.12, 0.18][l]!; },
  },
  {
    id: 'peso', name: 'Aligerado', note: 'Menos peso: acelera, frena y gira con menos esfuerzo.', prices: [1500, 4000, 9000],
    apply: (p, l) => { const f = [1, 0.96, 0.92, 0.88][l]!; scale(p, 'mass', f); scale(p, 'inertia', f); },
  },
];

export const MAX_LEVEL = 3;
export type Levels = Record<PartId, number>;
export const STOCK: Levels = { motor: 0, neumaticos: 0, suspension: 0, frenos: 0, diferencial: 0, peso: 0 };

export function applyTuning(base: CarParams, levels: Levels): CarParams {
  const p = { ...base };
  for (const part of PARTS) part.apply(p, Math.max(0, Math.min(MAX_LEVEL, levels[part.id] ?? 0)));
  return p;
}

export interface CarStats {
  zeroTo150: number; // s (a 100 km/h el coche ya patina de atrás; a 150 se nota el motor)
  topKmh: number;
  gripG: number; // agarre lateral medio
  brake100: number; // m de 100 km/h a parado
}

/** Mide el coche con una simulación corta (unos pocos miles de pasos). */
export function measure(p: CarParams): CarStats {
  const dt = 1 / 120, none = { steer: 0, brake: 0, handbrake: false };
  const s = createCarState();
  let zeroTo150 = 0;
  for (let i = 0; i < 120 * 22; i++) {
    stepCar(s, p, { ...none, throttle: 1 }, dt);
    if (!zeroTo150 && speedOf(s) * 3.6 >= 150) zeroTo150 = (i + 1) * dt;
  }
  const topKmh = speedOf(s) * 3.6;
  const b = createCarState(); b.vx = 100 / 3.6;
  let brake = 0;
  for (let i = 0; i < 120 * 8 && speedOf(b) > 0.5; i++) { stepCar(b, p, { ...none, throttle: 0, brake: 1 }, dt); brake = b.x; }
  return { zeroTo150: zeroTo150 || 22, topKmh, gripG: (p.muFront + p.muRear) / 2, brake100: brake };
}

export interface GarageSave { credits: number; owned: Levels; equipped: Levels }
export const START_CREDITS = 2500;

export const newSave = (): GarageSave => ({ credits: START_CREDITS, owned: { ...STOCK }, equipped: { ...STOCK } });

export const priceOf = (part: Part, level: number): number => part.prices[level - 1] ?? 0;

/** Compra el siguiente nivel de una pieza y lo monta. Devuelve false si no hay puntos o ya está al máximo. */
export function buy(save: GarageSave, id: PartId): boolean {
  const part = PARTS.find((x) => x.id === id)!;
  const next = save.owned[id] + 1;
  if (next > MAX_LEVEL) return false;
  const cost = priceOf(part, next);
  if (save.credits < cost) return false;
  save.credits -= cost;
  save.owned[id] = next;
  save.equipped[id] = next;
  return true;
}

/** Cambia el nivel montado entre los que ya tienes (gratis). */
export function equip(save: GarageSave, id: PartId, level: number): boolean {
  if (level < 0 || level > save.owned[id]) return false;
  save.equipped[id] = level;
  return true;
}

/** Lee un guardado, descartando lo inválido. */
export function sanitize(raw: unknown): GarageSave {
  const out = newSave();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<GarageSave>;
  if (typeof r.credits === 'number' && Number.isFinite(r.credits) && r.credits >= 0) out.credits = Math.floor(r.credits);
  for (const part of PARTS) {
    const o = Number(r.owned?.[part.id] ?? 0), e = Number(r.equipped?.[part.id] ?? 0);
    out.owned[part.id] = Math.max(0, Math.min(MAX_LEVEL, Number.isFinite(o) ? Math.floor(o) : 0));
    out.equipped[part.id] = Math.max(0, Math.min(out.owned[part.id], Number.isFinite(e) ? Math.floor(e) : 0));
  }
  return out;
}
