/**
 * Modelo híbrido arcade de dos ejes ("bicicleta") en el plano.
 * Unidades SI. Ejes del chasis: u = adelante, v = izquierda. Giro y volante positivos = izquierda.
 * Sin DOM ni renderer: se puede probar y simular en Node.
 */
import { approach, clamp } from './math';

export interface CarParams {
  id: string;
  name: string;
  mass: number; // kg
  inertia: number; // kg·m²
  cgToFront: number; // m
  cgToRear: number; // m
  cgHeight: number; // m
  muFront: number;
  muRear: number;
  peakSlipFront: number; // rad
  peakSlipRear: number; // rad
  slideRatioFront: number; // agarre que queda muy pasado el pico (0..1)
  slideRatioRear: number;
  engineForce: number; // N
  topSpeed: number; // m/s
  brakeForce: number; // N
  brakeBiasFront: number; // 0..1
  throttleSlip: number; // cuánto agarre lateral trasero consume el gas (0..1)
  handbrakeGrip: number; // factor de agarre lateral trasero con freno de mano
  handbrakeDrag: number; // fracción de mu·Fz trasero que frena
  maxSteer: number; // rad
  steerRate: number; // rad/s
  counterAssist: number; // 0..1, ayuda de contravolante
  driftGripLoss: number; // agarre trasero que se pierde al mantener el gas derrapando (0..1)
  releaseAssist: number; // ayuda de contravolante con el stick suelto
  downforce?: number; // agarre lateral extra a alta velocidad: 1 + downforce·(v/40)²
  softSlipLimit: number; // rad, a partir de aquí se amortigua el giro
  spinDamping: number; // 1/s
  dragCoeff: number; // N/(m/s)²
  rollingResistance: number; // N/(m/s)
  idleDriftHold?: number; // 0..1: cuánto del derrape sostenido por gas se mantiene con el stick suelto (menos = el coche se endereza antes)
  slideScrub?: number; // N/(m/s): el neumático arrastrado de lado frena; sin esto un derrape con gas a fondo acelera y abre la curva
}

export interface CarInput {
  steer: number; // -1..1
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: boolean;
}

export interface CarState {
  x: number;
  y: number;
  heading: number; // rad
  vx: number; // m/s, mundo
  vy: number;
  yawRate: number; // rad/s
  steer: number; // rad, ángulo real de las ruedas
  accelLong: number; // m/s², filtrada (transferencia de peso)
}

export const NEUTRAL: CarInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };
const G = 9.81;
const KINEMATIC_BELOW = 4; // m/s

export const createCarState = (x = 0, y = 0, heading = 0): CarState => ({
  x, y, heading, vx: 0, vy: 0, yawRate: 0, steer: 0, accelLong: 0,
});

export const speedOf = (s: CarState): number => Math.hypot(s.vx, s.vy);

export function bodyVelocity(s: CarState): { u: number; v: number } {
  const c = Math.cos(s.heading);
  const n = Math.sin(s.heading);
  return { u: s.vx * c + s.vy * n, v: -s.vx * n + s.vy * c };
}

/** Ángulo entre el morro y la trayectoria (rad, con signo). 0 si casi parado. */
export function slipAngle(s: CarState): number {
  if (speedOf(s) < 1) return 0;
  const { u, v } = bodyVelocity(s);
  return Math.atan2(v, u);
}

/** Curva de neumático normalizada: sube hasta 1 en el pico y decae suave hasta slideRatio. */
export function tireCurve(alpha: number, peak: number, slideRatio: number): number {
  const s = Math.abs(alpha) / peak;
  const f = s <= 1 ? s * (2 - s) : slideRatio + (1 - slideRatio) * Math.exp(-(((s - 1) / 1.6) ** 2));
  return Math.sign(alpha) * f;
}

export function stepCar(s: CarState, p: CarParams, input: CarInput, dt: number): void {
  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  const steerIn = clamp(input.steer, -1, 1);
  let { u, v } = bodyVelocity(s);
  const speed = Math.hypot(u, v);
  const L = p.cgToFront + p.cgToRear;
  const dir = u >= 0 ? 1 : -1;

  // Volante: en agarre, el recorrido se ajusta a lo que el neumático puede dar a esa velocidad
  // (si no, un toque a 70 km/h provoca un trompo). Derrapando se abre todo para contravolantear.
  const beta = u > 2 ? Math.atan2(v, u) : 0;
  const dfl = 1 + (p.downforce ?? 0) * Math.min(1.4, (speed / 40) ** 2);
  const gripLimit = Math.atan((L * p.muFront * dfl * G) / Math.max(speed * speed, 1)) + p.peakSlipFront;
  const drifting = clamp((Math.abs(beta) - 0.12) / 0.2, 0, 1);
  const calm = Math.min(p.maxSteer, gripLimit);
  const reach = calm + (p.maxSteer - calm) * drifting;
  // Con el stick suelto las ruedas siguen la trayectoria (el coche se endereza solo); mandando, ayuda menos.
  const assist = p.counterAssist + (p.releaseAssist - p.counterAssist) * (1 - Math.min(1, Math.abs(steerIn) * 3));
  const target = clamp(steerIn * reach + assist * beta, -p.maxSteer, p.maxSteer);
  s.steer += clamp(target - s.steer, -p.steerRate * dt, p.steerRate * dt);

  // Carga por eje con transferencia de peso longitudinal.
  const transfer = (p.mass * s.accelLong * p.cgHeight) / L;
  const loadF = Math.max(0, (p.mass * G * p.cgToRear) / L - transfer);
  const loadR = Math.max(0, (p.mass * G * p.cgToFront) / L + transfer);

  // Fuerzas longitudinales.
  let driveR = throttle * p.engineForce * Math.max(0, 1 - (Math.max(0, u) / p.topSpeed) ** 2);
  const reversing = brake > 0 && throttle === 0 && u < 0.5;
  if (reversing && u > -8) driveR = -brake * p.engineForce * 0.4;
  const brakeTotal = reversing ? 0 : brake * p.brakeForce * clamp(u / 0.5, -1, 1);
  let longF = -brakeTotal * p.brakeBiasFront;
  let longR = driveR - brakeTotal * (1 - p.brakeBiasFront);
  const maxR = p.muRear * loadR;
  if (input.handbrake) longR = -p.handbrakeDrag * maxR * clamp(u / 0.5, -1, 1);
  longR = clamp(longR, -maxR, maxR);
  longF = clamp(longF, -p.muFront * loadF, p.muFront * loadF);

  // Fuerzas laterales, con círculo de fricción simplificado en el eje trasero.
  const uRef = Math.max(Math.abs(u), 1);
  const alphaF = Math.atan2(v + p.cgToFront * s.yawRate, uRef) - s.steer * dir;
  const alphaR = Math.atan2(v - p.cgToRear * s.yawRate, uRef);
  const used = maxR > 0 ? longR / maxR : 0;
  const combined = Math.sqrt(Math.max(0.05, 1 - p.throttleSlip * used * used));
  // Histéresis arcade: ya derrapando, el gas mantiene suelto el tren trasero; al soltarlo, vuelve el agarre.
  const sliding = u > 2 ? clamp((Math.abs(Math.atan2(v, u)) - 0.12) / 0.2, 0, 1) : 0;
  const hold = (p.idleDriftHold ?? 1) + (1 - (p.idleDriftHold ?? 1)) * clamp(Math.abs(steerIn) * 3, 0, 1);
  const rearGrip = input.handbrake ? p.handbrakeGrip : combined * (1 - p.driftGripLoss * hold * sliding * clamp((throttle - 0.35) / 0.4, 0, 1));
  const latF = -dfl * p.muFront * loadF * tireCurve(alphaF, p.peakSlipFront, p.slideRatioFront);
  const latR = -dfl * maxR * rearGrip * tireCurve(alphaR, p.peakSlipRear, p.slideRatioRear);

  const cs = Math.cos(s.steer);
  const sn = Math.sin(s.steer);
  const scrub = (p.slideScrub ?? 0) * u * clamp((Math.abs(Math.atan2(v, Math.max(u, 1))) - 0.1) / 0.5, 0, 1);
  const forceU = longR + longF * cs - latF * sn - p.dragCoeff * u * Math.abs(u) - p.rollingResistance * u - scrub;
  const forceV = latR + latF * cs + longF * sn;
  const torque = p.cgToFront * (latF * cs + longF * sn) - p.cgToRear * latR;

  const au = forceU / p.mass;
  u += (au + v * s.yawRate) * dt;
  v += (forceV / p.mass - u * s.yawRate) * dt;
  s.yawRate += (torque / p.inertia) * dt;

  // Estabilizador: solo actúa si el giro está aumentando un derrape ya excesivo.
  const slip = u > 1 ? Math.atan2(v, u) : 0;
  // Si empuja el stick hacia el giro con gas (o freno de mano) y va despacio, quiere un donut: no se frena.
  // A velocidad de curva el estabilizador sigue, para que el derrape se quede en ~35° y salga la curva.
  const push = Math.abs(steerIn) > 0.5 && steerIn * s.yawRate > 0 && (throttle > 0.4 || input.handbrake) ? clamp((15 - speed) / 6, 0, 1) : 0;
  if (Math.abs(slip) > p.softSlipLimit && s.yawRate * slip < 0) s.yawRate *= Math.exp(-p.spinDamping * (1 - push) * dt);

  // A baja velocidad las ecuaciones de deslizamiento oscilan: mezcla con giro cinemático.
  const low = 1 - clamp(speed / KINEMATIC_BELOW, 0, 1);
  if (low > 0) {
    const rKin = (u * Math.tan(s.steer)) / L;
    s.yawRate = approach(s.yawRate, rKin, 30 * low, dt);
    v = approach(v, rKin * p.cgToRear, 30 * low, dt);
  }
  if (throttle === 0 && brake === 0 && Math.abs(u) < 0.15 && Math.abs(v) < 0.15) {
    u = 0; v = 0; s.yawRate = 0;
  }

  s.accelLong = approach(s.accelLong, au, 9, dt);
  s.heading += s.yawRate * dt;
  const c = Math.cos(s.heading);
  const n = Math.sin(s.heading);
  s.vx = u * c - v * n;
  s.vy = u * n + v * c;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
}
