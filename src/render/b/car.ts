/** Coche 3D: materiales PBR, ruedas, balanceo, sombras, faros y luces de las farolas cercanas. */
import {
  AdditiveBlending, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, type Object3D, PointLight, type Scene, type Texture, Vector2,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clamp } from '../../core/math';
import type { Lamp } from '../../core/track';
import { bodyVelocity, type CarInput, type CarState } from '../../core/vehicle';
import { CarGround, type RankedLamp, rankLamps } from '../common/carGround';

const WHEEL_R = 0.325;
export class CarView {
  readonly root = new Group();
  private readonly chassis = new Group();
  private readonly wheels: Object3D[] = [];
  private spin = [0, 0, 0, 0];
  private roll = 0;
  private pitch = 0;
  private readonly tail: MeshStandardMaterial[] = [];
  private readonly lights: PointLight[] = [];
  private readonly ground: CarGround;

  /** parent: grupo que también se refleja en el asfalto; scene: donde van las sombras de contacto y los faros. */
  private constructor(model: Group, parent: Object3D, scene: Scene, env: Texture, private readonly lamps: Lamp[]) {
    scene.environment = env;
    parent.add(new HemisphereLight(0x8fa6d8, 0x2a2118, 0.55));
    const moon = new DirectionalLight(0xaac4ff, 0.7);
    moon.position.set(-6, 10, -5);
    parent.add(moon);
    for (let i = 0; i < 3; i++) {
      const l = new PointLight(0xffb347, 0, 34, 1.6);
      this.lights.push(l);
      parent.add(l);
    }
    this.applyMaterials(model);
    for (const name of ['body', 'cabin', 'interior']) {
      const part = model.getObjectByName(name);
      if (!part) throw new Error(`Falta ${name} en el modelo`);
      this.chassis.add(part);
    }
    for (const name of ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']) {
      const wheel = model.getObjectByName(name);
      if (!wheel) throw new Error(`Falta ${name} en el modelo`);
      wheel.rotation.order = 'YZX';
      this.wheels.push(wheel);
      this.root.add(wheel);
    }
    this.root.add(this.chassis);

    this.ground = new CarGround(scene, false);
    this.root.traverse((o) => { o.castShadow = true; });
    parent.add(this.root);
  }

  static async load(url: string, parent: Object3D, scene: Scene, env: Texture, lamps: Lamp[]): Promise<CarView> {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new CarView(gltf.scene, parent, scene, env, lamps);
  }

  private applyMaterials(model: Group): void {
    const cache = new Map<string, MeshStandardMaterial | MeshBasicMaterial>();
    const glass: Mesh[] = [];
    model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const source = o.material as MeshStandardMaterial;
      const name = source.name;
      if (name === 'glass') { glass.push(o); return; }
      let m = cache.get(name);
      if (!m) {
        if (name === 'paint') {
          if (source.map) source.map.anisotropy = 8;
          m = new MeshPhysicalMaterial({
            map: source.map, normalMap: source.normalMap, normalScale: new Vector2(0.9, 0.9), roughness: 0.36, metalness: 0.22,
            clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.55,
          });
        } else if (name === 'lamp_head') {
          m = new MeshBasicMaterial({ color: new Color(0.92, 0.96, 1), toneMapped: false });
        } else if (name === 'lamp_drl') {
          m = new MeshBasicMaterial({ color: new Color(0.55, 0.95, 1), toneMapped: false });
        } else if (name.startsWith('lamp_tail')) {
          const t = new MeshStandardMaterial({ color: 0x4a0208, roughness: 0.15, metalness: 0.3, emissive: 0xff0a1e, emissiveIntensity: 0.8 });
          t.userData.core = name === 'lamp_tail_core';
          this.tail.push(t);
          m = t;
        } else {
          source.envMapIntensity = name === 'chrome' || name === 'rim' || name === 'carbon' ? 1.6 : 0.7;
          m = source;
        }
        cache.set(name, m);
      }
      o.material = m;
    });
    // Cristal: un tinte translúcido y, encima, solo los reflejos sumados.
    const tint = new MeshBasicMaterial({ color: 0x07131f, transparent: true, opacity: 0.52, depthWrite: false });
    const shine = new MeshStandardMaterial({
      color: 0x000000, roughness: 0.045, metalness: 0.0, envMapIntensity: 3.2, transparent: true,
      blending: AdditiveBlending, depthWrite: false,
    });
    for (const pane of glass) {
      pane.material = tint;
      pane.renderOrder = 6;
      const reflection = new Mesh(pane.geometry, shine);
      reflection.renderOrder = 7;
      pane.add(reflection);
    }
  }

  update(car: CarState, input: CarInput, dt: number): void {
    const { u, v } = bodyVelocity(car);
    this.root.position.set(car.x, 0, -car.y);
    this.root.rotation.y = car.heading;

    // Balanceo y cabeceo suaves por la aceleración lateral y longitudinal.
    const k = 1 - Math.exp(-dt * 8);
    this.roll += (clamp(car.yawRate * u * 0.0042, -0.075, 0.075) - this.roll) * k;
    this.pitch += (clamp(car.accelLong * 0.0035, -0.04, 0.04) - this.pitch) * k;
    this.chassis.rotation.set(this.roll, 0, this.pitch);
    this.chassis.position.z = Math.sin(this.roll) * 0.4;

    const sliding = Math.abs(v) > 3 && input.throttle > 0.5;
    this.wheels.forEach((wheel, i) => {
      const rear = i >= 2;
      let rate = u / WHEEL_R;
      if (rear && input.handbrake) rate = 0;
      else if (rear && sliding) rate = u / WHEEL_R + 28;
      this.spin[i] = (this.spin[i]! + rate * dt) % (Math.PI * 2);
      wheel.rotation.set(0, i < 2 ? car.steer : 0, -this.spin[i]!);
    });

    const braking = (input.brake > 0.1 && u > 0.5) || input.handbrake;
    for (const t of this.tail) t.emissiveIntensity = (braking ? 3.4 : 0.9) * (t.userData.core ? 1.6 : 1);

    const ranked = rankLamps(this.lamps, car.x, car.y);
    this.ground.update(car, input, ranked);
    this.updateLamps(ranked);
  }

  /** Las tres farolas que más iluminan el coche dan luz real sobre la carrocería. */
  private updateLamps(ranked: RankedLamp[]): void {
    this.lights.forEach((light, i) => {
      const { l } = ranked[i]!;
      light.position.set(l.x, Math.max(3, l.z * 0.75), -l.y);
      light.color.set(l.color);
      // Se desvanece al acercarse a la siguiente candidata para que no haya saltos.
      const fade = clamp((ranked[i]!.w - ranked[3]!.w) / (ranked[i]!.w + 1e-9) * 2.5, 0, 1);
      light.intensity = 95 * l.power * fade;
    });
  }
}
