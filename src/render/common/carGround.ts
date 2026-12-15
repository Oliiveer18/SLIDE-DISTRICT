/** Lo que el coche proyecta sobre el suelo en ambas versiones: sombras, faros y resplandor de pilotos. */
import { AdditiveBlending, Color, Group, Mesh, MeshBasicMaterial, type Object3D, PlaneGeometry } from 'three';
import { clamp } from '../../core/math';
import type { Lamp } from '../../core/track';
import { bodyVelocity, type CarInput, type CarState } from '../../core/vehicle';
import { beam, carShadow, glow } from './textures';

export const flat = (w: number, h: number, material: MeshBasicMaterial): Mesh => {
  const m = new Mesh(new PlaneGeometry(w, h), material);
  m.rotation.x = -Math.PI / 2;
  return m;
};

export interface RankedLamp { l: Lamp; w: number }

let cached: { lamps: Lamp[]; x: number; y: number; ranked: RankedLamp[] } | null = null;

/**
 * Farolas ordenadas por lo que iluminan al coche. El coche, la cámara y la sombra lo piden en el mismo fotograma
 * con la misma posición: se calcula una vez y se reutiliza (el resultado es el mismo array ordenado).
 */
export const rankLamps = (lamps: Lamp[], x: number, y: number): RankedLamp[] => {
  if (cached && cached.lamps === lamps && cached.x === x && cached.y === y) return cached.ranked;
  const ranked = lamps.map((l) => ({ l, w: l.power / (16 + (l.x - x) ** 2 + (l.y - y) ** 2) })).sort((a, b) => b.w - a.w);
  cached = { lamps, x, y, ranked };
  return ranked;
};

export class CarGround {
  private readonly tailGlow: Mesh;
  private readonly shadows: Mesh[] = [];
  private readonly ground = new Group();

  /** lampShadows: en la versión B las sombras de las farolas son de verdad (mapa de sombras). */
  constructor(scene: Object3D, private readonly lampShadows = true) {
    const shadow = carShadow();
    for (let i = 0; i < 3; i++) {
      const s = flat(i === 0 ? 4.75 : 4.6, i === 0 ? 2.45 : 2.2,
        new MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false, toneMapped: false, opacity: i === 0 ? 0.85 : 0 }));
      s.position.y = 0.012 + i * 0.001;
      s.renderOrder = 3;
      this.shadows.push(s);
      scene.add(s);
    }
    const beamMesh = flat(11, 6.4, new MeshBasicMaterial({
      map: beam(), color: new Color(0.55, 0.66, 0.85), transparent: true, opacity: 0.26, blending: AdditiveBlending,
      depthWrite: false, toneMapped: false,
    }));
    beamMesh.position.set(1.95 + 5.5, 0.03, 0);
    beamMesh.renderOrder = 4;
    this.tailGlow = flat(2.6, 3.2, new MeshBasicMaterial({
      map: glow(), color: new Color(1, 0.04, 0.08), transparent: true, opacity: 0.3, blending: AdditiveBlending,
      depthWrite: false, toneMapped: false,
    }));
    this.tailGlow.position.set(-2.5, 0.035, 0);
    this.tailGlow.renderOrder = 4;
    this.ground.add(beamMesh, this.tailGlow);
    scene.add(this.ground);
  }

  update(car: CarState, input: CarInput, ranked: RankedLamp[]): void {
    this.ground.position.set(car.x, 0, -car.y);
    this.ground.rotation.y = car.heading;
    const braking = (input.brake > 0.1 && bodyVelocity(car).u > 0.5) || input.handbrake;
    (this.tailGlow.material as MeshBasicMaterial).opacity = braking ? 0.75 : 0.3;
    this.tailGlow.scale.setScalar(braking ? 1.35 : 1);

    const base = this.shadows[0]!;
    base.position.x = car.x;
    base.position.z = -car.y;
    base.rotation.z = car.heading;
    for (let i = 1; i < 3 && this.lampShadows; i++) {
      const s = this.shadows[i]!;
      const { l, w } = ranked[i - 1]!;
      const dx = car.x - l.x, dy = car.y - l.y;
      const d = Math.hypot(dx, dy) || 1;
      const length = Math.min(1.3, 0.25 + d * 0.07);
      s.position.x = car.x + (dx / d) * length;
      s.position.z = -(car.y + (dy / d) * length);
      s.rotation.z = car.heading;
      (s.material as MeshBasicMaterial).opacity = clamp(w * 45, 0, 0.55) * clamp(d / 3, 0, 1);
    }
  }
}
