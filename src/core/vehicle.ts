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
  driftIntent?: number; // cuánto suelta el eje trasero el gas con el stick girado (0..1)
  engineBrake?: number; // N: al soltar el gas el coche frena solo, como un coche de verdad
  driftSpeed0?: number; // m/s: por debajo, girar nunca derrapa
  driftSpeed1?: number; // m/s: a partir de aquí el derrape llega al máximo
  driftStick0?: number; // 0..1: stick mínimo para que empiece el derrape
  driftGrip?: number; // agarre lateral extra derrapando con el stick hacia el giro: cierra la curva
  driftPull?: number; // rad/s²: máximo empuje del giro al entrar en el derrape (menos = entrada más suave)
  yawAccelMax?: number; // rad/s²: tope a lo rápido que puede empezar o parar el giro
  donutYaw?: number; // rad/s: giro sostenido de un donut (stick a tope + gas, ya de lado, o freno de mano)
  donutSpeed?: number; // m/s: velocidad que mantiene el coche dando vueltas
  driftDrive?: number; // empuje extra con gas mientras va de lado: compensa lo que frena el neumático arrastrado
  driftAngle?: number; // rad: ángulo de derrape al máximo de gas y stick
  driftDamp?: number; // amortiguación de ese empuje
  driftHold?: number; // rad/s² por rad: cuánto empuja el coche hacia el ángulo que pide el conductor
  downforce?: number; // agarre lateral extra a alta velocidad: 1 + downforce·min(1,4,(v/40)²)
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
  slipRate?: number; // rad/s, ángulo de deriva filtrado
  slipPrev?: number;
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
  const yawStart = s.yawRate;
  // Donut: se inicia con el freno de mano (o ya yendo de lado) y se sostiene mientras el stick siga a tope hacia el giro y
  // haya gas. Mantiene la vuelta y la velocidad: no se para ni recupera agarre a mitad.
  const sideways = speed > 3 && (Math.abs(v) > 0.4 * Math.abs(u) || u < 1);
  const sustain = Math.abs(steerIn) > 0.9 && steerIn * s.yawRate > 0 && throttle > 0.4 && sideways;
  const kick = input.handbrake && Math.abs(steerIn) > 0.7 && speed > 3;
  const spinD = p.donutYaw && (sustain || kick) ? clamp((11 - speed) / 3, 0, 1) : 0;

  // Volante: en agarre, el recorrido se ajusta a lo que el neumático puede dar a esa velocidad
  // (si no, un toque a 70 km/h provoca un trompo). Derrapando se abre todo para contravolantear.
  const beta = u > 2 ? Math.atan2(v, u) : 0;
  const intoTurn = clamp(-Math.sign(beta) * steerIn, 0, 1);
  const driftBoost = 1 + (p.driftGrip ?? 0) * clamp((Math.abs(beta) - 0.15) / 0.25, 0, 1) * clamp((intoTurn - 0.4) / 0.6, 0, 1);
  const dfl = (1 + (p.downforce ?? 0) * Math.min(1.4, (speed / 40) ** 2)) * driftBoost;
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
  const combinedRaw = Math.sqrt(Math.max(0.05, 1 - p.throttleSlip * used * used));
  // Derrape progresivo: el tren trasero suelta agarre de forma continua con (gas × stick × velocidad) y con el
  // ángulo que ya lleva. Poco stick y poco gas = deslizamiento pequeño; más de los dos = más ángulo. Sin escalón.
  const power = clamp((throttle - 0.2) / 0.6, 0, 1);
  // Girar normal no derrapa: hace falta ir rápido Y mover el stick bastante. Con el stick a menos de ~45% o por debajo
  // de ~50 km/h el coche sigue agarrado; el freno de mano lo provoca a cualquier velocidad.
  const speedGate = clamp((speed - (p.driftSpeed0 ?? 7)) / ((p.driftSpeed1 ?? 17) - (p.driftSpeed0 ?? 7)), 0, 1);
  // Ya derrapando, el derrape sigue hasta ir despacio (~30 km/h): no se acaba solo a mitad de curva.
  const slideNow = u > 2 ? clamp((Math.abs(Math.atan2(v, u)) - 0.15) / 0.3, 0, 1) : 0;
  const speedF = p.driftSpeed0 === undefined ? speedGate : Math.max(speedGate, slideNow * clamp((speed - 6) / 4, 0, 1));
  const stickF = clamp((Math.abs(steerIn) - (p.driftStick0 ?? 0)) / (1 - (p.driftStick0 ?? 0)), 0, 1);
  const intent = power * Math.pow(stickF, 1.2) * speedF;
  const betaAbs = u > 2 ? Math.abs(Math.atan2(v, u)) : 0;
  const hold = (p.idleDriftHold ?? 1) + (1 - (p.idleDriftHold ?? 1)) * clamp(Math.abs(steerIn) * 3, 0, 1);
  const slide = clamp((betaAbs - 0.04) / 0.4, 0, 1) * power * hold * (p.driftAngle ? 0.12 : 1);
  const loose = clamp(p.driftIntent !== undefined ? p.driftIntent * intent + slide : slide, 0, 1);
  // El gas solo le quita agarre al eje trasero a velocidad de derrape; girando despacio el coche sigue agarrado.
  const combined = 1 - (1 - combinedRaw) * (p.driftSpeed0 === undefined ? 1 : speedF * (0.15 + 0.85 * Math.sqrt(stickF)));
  const rearGrip = input.handbrake ? p.handbrakeGrip : combined * (1 - p.driftGripLoss * loose) * (1 - 0.5 * spinD);
  const latF = -dfl * p.muFront * loadF * tireCurve(alphaF, p.peakSlipFront, p.slideRatioFront);
  const latR = -dfl * maxR * rearGrip * tireCurve(alphaR, p.peakSlipRear, p.slideRatioRear);

  const cs = Math.cos(s.steer);
  const sn = Math.sin(s.steer);
  const scrub = (p.slideScrub ?? 0) * u * clamp((Math.abs(Math.atan2(v, Math.max(u, 1))) - 0.1) / 0.5, 0, 1);
  const sideSlip = u > 2 ? Math.abs(Math.atan2(v, u)) : 0;
  const driftPush = (p.driftDrive ?? 0) * throttle * Math.abs(latR) * Math.sin(Math.min(sideSlip, 1.0)) * clamp((1.2 - sideSlip) / 0.4, 0, 1) * (1 - 0.9 * clamp((Math.abs(steerIn) - 0.85) / 0.15, 0, 1)) * clamp(1 - u / (p.topSpeed * 0.85), 0, 1);
  const engineBraking = (p.engineBrake ?? 0) * clamp(1 - throttle / 0.15, 0, 1) * clamp(u / 3, -1, 1) * (1 + Math.min(1, Math.abs(u) / 40));
  const forceU = longR + longF * cs - latF * sn - engineBraking - p.dragCoeff * u * Math.abs(u) - p.rollingResistance * u - scrub + driftPush;
  const forceV = latR + latF * cs + longF * sn;
  const torque = p.cgToFront * (latF * cs + longF * sn) - p.cgToRear * latR;

  const au = forceU / p.mass;
  u += (au + v * s.yawRate) * dt;
  v += (forceV / p.mass - u * s.yawRate) * dt;
  s.yawRate += (torque / p.inertia) * dt;

  // El ángulo que pide el conductor (gas × stick × velocidad) es el que el coche busca: sube y baja sin escalones.
  // Resorte hacia ese ángulo con amortiguación sobre la velocidad de cambio del ángulo, para que no oscile.
  // Ya derrapando, empujar el stick hacia el giro pide más ángulo y contravolantear lo reduce.
  const donut = Math.abs(steerIn) > 0.5 && steerIn * s.yawRate > 0 && (throttle > 0.4 || input.handbrake) ? clamp((18 - speed) / 7, 0, 1) : 0;
  if (u > 4) {
    const now = Math.atan2(v, u);
    const rate = (now - (s.slipPrev ?? now)) / dt;
    s.slipRate = (s.slipRate ?? 0) + (rate - (s.slipRate ?? 0)) * Math.min(1, dt * 30);
    s.slipPrev = now;
    if (p.driftAngle && p.driftHold && intent > 0.02 && donut < 0.5) {
      const side = Math.abs(now) > 0.08 ? Math.sign(now) : -Math.sign(steerIn);
      const along = -side * steerIn;
      const wanted = side * clamp(along, 0, 1) ** 1.3 * power * speedF * p.driftAngle;
      const gain = clamp(intent * 4, 0, 1) * (1 - donut * 2);
      const pull = p.driftHold * (now - wanted) + (p.driftDamp ?? 0) * s.slipRate;
      s.yawRate += clamp(pull, -(p.driftPull ?? 9), p.driftPull ?? 9) * dt * gain;
    }
  } else s.slipPrev = undefined;

  // Estabilizador: solo actúa si el giro está aumentando un derrape ya excesivo.
  const slip = u > 1 ? Math.atan2(v, u) : 0;
  // Si empuja el stick hacia el giro con gas (o freno de mano) y va despacio, quiere un donut: no se frena.
  // A velocidad de curva el estabilizador sigue, para que el derrape se quede en ~35° y salga la curva.
  const push = Math.abs(steerIn) > 0.5 && steerIn * s.yawRate > 0 && (throttle > 0.4 || input.handbrake) ? clamp((15 - speed) / 6, 0, 1) : 0;
  if (Math.abs(slip) > p.softSlipLimit && s.yawRate * slip < 0) s.yawRate *= Math.exp(-p.spinDamping * (1 - Math.max(push, spinD)) * dt);
  if (spinD > 0) {
    // Círculo cerrado a velocidad constante y con el coche de lado: la velocidad gira con el morro, sin salirse.
    const dirS = Math.sign(steerIn);
    s.yawRate = approach(s.yawRate, dirS * (p.donutYaw ?? 0), 9 * spinD, dt);
    const want = p.donutSpeed ?? 10;
    const beta = 1.25; // ~70° de lado
    const uT = want * Math.cos(beta);
    const vT = -dirS * want * Math.sin(beta);
    // Tira del coche hacia su círculo con un máximo de ~3 g: así no se para ni se escapa, pero sin saltos.
    const du = uT - u, dv = vT - v, dist = Math.hypot(du, dv);
    const step = Math.min(dist, 30 * spinD * dt);
    if (dist > 1e-6 && (throttle > 0.4 || input.handbrake || Math.hypot(u, v) > want)) { u += (du / dist) * step; v += (dv / dist) * step; }
  }

  // La entrada y la salida del giro son graduales: el coche tiene peso y no salta de 0 a 2 rad/s en una décima.
  // (solo frena el crecimiento del giro; contravolantear y enderezar siguen siendo inmediatos)
  if (p.yawAccelMax && Math.abs(s.yawRate) > Math.abs(yawStart)) s.yawRate = yawStart + clamp(s.yawRate - yawStart, -p.yawAccelMax * dt, p.yawAccelMax * dt);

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
