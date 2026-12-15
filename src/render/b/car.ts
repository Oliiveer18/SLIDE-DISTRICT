/** Coche 3D: materiales PBR, ruedas, balanceo, sombras, faros y luces de las farolas cercanas. */
import {
  AdditiveBlending, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  BufferGeometry, Float32BufferAttribute, Matrix4, MeshDepthMaterial, MeshStandardMaterial, type Material, type Object3D, PointLight, type Scene, type Texture, Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clamp } from '../../core/math';
import type { Lamp } from '../../core/track';
import { bodyVelocity, type CarInput, type CarState } from '../../core/vehicle';
import { CarGround, type RankedLamp, rankLamps } from '../common/carGround';

const WHEEL_R = 0.325;

/**
 * Une las piezas de un grupo que comparten material en una sola malla: el coche pasa de 48 mallas a unas 20,
 * y cada una de ellas se dibuja tres veces por fotograma (escena, reflejo y sombra). El aspecto no cambia:
 * la geometría se hornea en el espacio del grupo y los cristales (mismo color, mezcla conmutativa) siguen igual.
 */
function mergeByMaterial(group: Object3D): void {
  group.updateWorldMatrix(true, true);
  const inverse = new Matrix4().copy(group.matrixWorld).invert();
  const meshes: Mesh[] = [];
  group.traverse((o) => { if (o instanceof Mesh) meshes.push(o); });
  const buckets = new Map<string, { material: Material; renderOrder: number; geometries: BufferGeometry[]; sources: Mesh[] }>();
  for (const mesh of meshes) {
    const g = mesh.geometry;
    const relative = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    if (Array.isArray(mesh.material) || !g.index || relative.determinant() <= 0) { group.attach(mesh); continue; }
    const signature = `${(mesh.material as Material).uuid}|${mesh.renderOrder}|${Object.keys(g.attributes).sort().join(',')}`;
    let bucket = buckets.get(signature);
    if (!bucket) buckets.set(signature, bucket = { material: mesh.material as Material, renderOrder: mesh.renderOrder, geometries: [], sources: [] });
    bucket.geometries.push(g.clone().applyMatrix4(relative));
    bucket.sources.push(mesh);
  }
  for (const { material, renderOrder, geometries, sources } of buckets.values()) {
    const merged = geometries.length > 1 ? mergeGeometries(geometries) : geometries[0]!;
    if (!merged) { for (const m of sources) group.attach(m); continue; }
    merged.computeBoundingSphere();
    const mesh = new Mesh(merged, material);
    mesh.renderOrder = renderOrder;
    mesh.matrixAutoUpdate = true;
    for (const m of sources) m.removeFromParent();
    group.add(mesh);
  }
}
export class CarView {
  readonly root = new Group();
  private readonly chassis = new Group();
  private readonly wheels: Object3D[] = [];
  private spin = [0, 0, 0, 0];
  private roll = 0;
  private pitch = 0;
  private readonly tail: MeshStandardMaterial[] = [];
  private readonly lights: PointLight[] = [];
  private readonly lampColors = new Map<Lamp, Color>();
  /** Posición y giro de cada rueda respecto al coche; los usa el sombreador de las ruedas unidas. */
  private readonly wheelMatrices = [new Matrix4(), new Matrix4(), new Matrix4(), new Matrix4()];
  private wheelsMerged = false;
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
    mergeByMaterial(this.chassis);
    this.mergeWheels();

    this.ground = new CarGround(scene, false);
    this.root.traverse((o) => { o.castShadow = true; });
    parent.add(this.root);
  }

  /**
   * Las cuatro ruedas tienen siete materiales cada una: 28 mallas que se dibujaban tres veces por fotograma.
   * Aquí se unen por material (siete mallas en total) y cada vértice sabe a qué rueda pertenece; el
   * sombreador lo coloca con la matriz de esa rueda, que sigue calculándose en JS (dirección y giro).
   * Mismo resultado visual con una cuarta parte de las llamadas de dibujo, también en reflejo y sombra.
   */
  private mergeWheels(): void {
    const parts: { geometry: BufferGeometry; material: Material }[] = [];
    for (let id = 0; id < this.wheels.length; id++) {
      const wheel = this.wheels[id]!;
      wheel.updateWorldMatrix(true, true);
      const inverse = new Matrix4().copy(wheel.matrixWorld).invert();
      const meshes: Mesh[] = [];
      wheel.traverse((o) => { if (o instanceof Mesh) meshes.push(o); });
      for (const mesh of meshes) {
        const relative = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
        if (Array.isArray(mesh.material) || !mesh.geometry.index || relative.determinant() <= 0) return; // no se toca nada
        const geometry = mesh.geometry.clone().applyMatrix4(relative);
        geometry.setAttribute('wheelId', new Float32BufferAttribute(new Float32Array(geometry.attributes.position!.count).fill(id), 1));
        parts.push({ geometry, material: mesh.material });
      }
    }
    const uniform = { value: this.wheelMatrices };
    const inject = (shader: { vertexShader: string; uniforms: Record<string, { value: unknown }> }): void => {
      shader.uniforms.uWheel = uniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float wheelId;\nuniform mat4 uWheel[4];')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = mat3(uWheel[int(wheelId + 0.5)]) * objectNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (uWheel[int(wheelId + 0.5)] * vec4(transformed, 1.0)).xyz;');
    };
    const depth = new MeshDepthMaterial();
    depth.onBeforeCompile = inject;
    depth.customProgramCacheKey = () => 'rueda';
    const skins = new Map<Material, Material>();
    const buckets = new Map<Material, BufferGeometry[]>();
    for (const { geometry, material } of parts) {
      let skin = skins.get(material);
      if (!skin) {
        skin = material.clone();
        skin.onBeforeCompile = inject;
        skin.customProgramCacheKey = () => 'rueda';
        skins.set(material, skin);
        buckets.set(skin, []);
      }
      buckets.get(skin)!.push(geometry);
    }
    const merged: Mesh[] = [];
    for (const [skin, geometries] of buckets) {
      const geometry = mergeGeometries(geometries);
      if (!geometry) return;
      const mesh = new Mesh(geometry, skin);
      mesh.customDepthMaterial = depth;
      mesh.frustumCulled = false; // su esfera de límites está en el espacio de la rueda, no donde acaba dibujada
      merged.push(mesh);
    }
    for (const wheel of this.wheels) for (const child of [...wheel.children]) child.removeFromParent();
    for (const mesh of merged) this.root.add(mesh);
    this.wheelsMerged = true;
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
      if (this.wheelsMerged) {
        wheel.updateMatrix();
        this.wheelMatrices[i]!.copy(wheel.matrix);
      }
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
      let color = this.lampColors.get(l);
      if (!color) this.lampColors.set(l, color = new Color(l.color)); // interpretar el texto del color cada fotograma era trabajo tirado
      light.color.copy(color);
      // Se desvanece al acercarse a la siguiente candidata para que no haya saltos.
      const fade = clamp((ranked[i]!.w - ranked[3]!.w) / (ranked[i]!.w + 1e-9) * 2.5, 0, 1);
      light.intensity = 95 * l.power * fade;
    });
  }
}
