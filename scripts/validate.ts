/** Imprime las cifras del informe de Fase 0: `npm run validate`. */
import kestrel from '../src/data/cars/kestrel.json';
import mastodon from '../src/data/cars/mastodon.json';
import { DEG } from '../src/core/math';
import { slipAngle } from '../src/core/vehicle';
import { atSpeed, run, sustainedDrift } from './drivers';

for (const p of [kestrel, mastodon]) {
  const r = sustainedDrift(p);
  console.log(`${p.name}: derrape continuo ${r.longest.toFixed(2)} s de 8 | ángulo medio ${r.avgSlip.toFixed(1)}° (máx ${r.maxSlip.toFixed(1)}°) | velocidad media ${(r.avgSpeed * 3.6).toFixed(0)} km/h`);
}
// Barrido de 216 formas de conducir: ¿cuántas sostienen el derrape más de 4 s con los dos coches?
let good = 0, total = 0;
for (const k0 of [-0.2, 0, 0.25]) for (const kp of [0.02, 0.04, 0.07]) for (const kd of [0, 0.004, 0.01, 0.02])
  for (const tb of [0.6, 0.75, 0.9]) for (const kt of [0, 0.015]) {
    total++;
    const gains = { k0, kp, kd, tb, kt };
    if ([kestrel, mastodon].every((p) => sustainedDrift(p, 30, 8, gains).longest > 4)) good++;
  }
console.log(`Tolerancia: ${good} de ${total} estilos de conducción sintéticos sostienen más de 4 s`);
for (const p of [kestrel, mastodon]) {
  const worst = (steer: number, handbrake: boolean, seconds: number, v: number) => {
    const s = atSpeed(p, v);
    let max = 0;
    run(s, p, seconds, { steer, throttle: 0.35, brake: 0, handbrake }, (c) => { max = Math.max(max, Math.abs(slipAngle(c)) / DEG); });
    return max.toFixed(1);
  };
  console.log(`${p.name}: deslizamiento máx. con volante suave ${worst(0.2, false, 3, 20)}°, a tope ${worst(1, false, 3, 20)}°, con freno de mano 0,7 s ${worst(1, true, 0.7, 24)}°`);
}
const mb = (bytes: number) => (bytes / 1024 ** 2).toFixed(1);
const mip = 4 / 3;
console.log(`Atlas de 64 rotaciones 512×512 RGBA: ${mb(64 * 512 * 512 * 4)} MiB por coche`);
console.log(`Atlas de 128 rotaciones 512×512 RGBA: ${mb(128 * 512 * 512 * 4)} MiB por coche`);
console.log(`Capas 3 × 256×512 RGBA + mipmaps: ${mb(3 * 256 * 512 * 4 * mip)} MiB por coche`);
console.log(`Lienzo nativo iPhone 14 (2532×1170, RGBA): ${mb(2532 * 1170 * 4)} MiB; a DPR 2 (1688×780): ${mb(1688 * 780 * 4)} MiB; píxeles DPR2/nativo ${((1688 * 780) / (2532 * 1170) * 100).toFixed(0)} %`);
