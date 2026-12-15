/** Dibujo del tráfico y de los semáforos: coches en instancias, conos de faros sobre el asfalto y luces que cambian. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4,
  Mesh, PlaneGeometry, ShaderMaterial, type Texture,
} from 'three';
import type { CityData } from '../../core/city';
import { signalState, type Traffic } from '../../core/traffic';
import type { SharedUniforms } from '../b/harbor3d';
import type { SignalHead } from './build';

type V3 = [number, number, number];

/** Cajas con colores por vértice y la "pieza" en un cuarto atributo: 0 carrocería, 1 cristal, 2 faro, 3 piloto, 4 oscuro. */
class Parts {
  p: number[] = []; n: number[] = []; c: number[] = []; part: number[] = []; i: number[] = [];
  box(cx: number, cy: number, l: number, w: number, z0: number, z1: number, col: V3, part: number, taper = 0): void {
    // Ejes locales del coche: x adelante, y a la izquierda, z arriba (se convierte a Three: x, z, -y).
    const hl = l / 2, hw = w / 2, t = taper;
    const v: V3[] = [
      [cx - hl, cy - hw, z0], [cx + hl, cy - hw, z0], [cx + hl, cy + hw, z0], [cx - hl, cy + hw, z0],
      [cx - hl + t, cy - hw + t * 0.5, z1], [cx + hl - t, cy - hw + t * 0.5, z1], [cx + hl - t, cy + hw - t * 0.5, z1], [cx - hl + t, cy + hw - t * 0.5, z1],
    ];
    const faces: [number[], V3][] = [
      [[0, 1, 5, 4], [0, -1, 0]], [[1, 2, 6, 5], [1, 0, 0]], [[2, 3, 7, 6], [0, 1, 0]], [[3, 0, 4, 7], [-1, 0, 0]], [[4, 5, 6, 7], [0, 0, 1]],
    ];
    for (const [idx, nrm] of faces) {
      const base = this.p.length / 3;
      for (const k of idx) { const q = v[k]!; this.p.push(q[0], q[2], -q[1]); this.n.push(nrm[0], nrm[2], -nrm[1]); this.c.push(col[0], col[1], col[2]); this.part.push(part); }
      this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('part', new BufferAttribute(new Float32Array(this.part), 1));
    g.setIndex(new BufferAttribute(new Uint16Array(this.i), 1));
    return g;
  }
}

function carGeometry(model: number): BufferGeometry {
  const P = new Parts();
  const body: V3 = [1, 1, 1], glass: V3 = [0.04, 0.06, 0.1], dark: V3 = [0.02, 0.02, 0.025];
  const L = [4.45, 3.9, 4.2][model]!, W = [1.78, 1.68, 1.66][model]!;
  const roofH = [1.42, 1.48, 1.78][model]!;
  P.box(0, 0, L, W, 0.3, 0.86, body, 0, 0.06);                          // carrocería baja
  P.box(model === 2 ? 0.2 : -0.2, 0, L * (model === 2 ? 0.72 : 0.5), W * 0.9, 0.86, roofH, body, 0, model === 2 ? 0.1 : 0.5); // cabina
  P.box(model === 2 ? 0.2 : -0.2, 0, L * (model === 2 ? 0.72 : 0.5) + 0.02, W * 0.92, 0.95, roofH - 0.07, glass, 1, model === 2 ? 0.1 : 0.5); // cristales
  for (const sx of [1, -1]) for (const sy of [1, -1]) P.box(sx * L * 0.32, sy * (W / 2 - 0.1), 0.7, 0.26, 0.0, 0.62, dark, 4);
  P.box(0, 0, L + 0.02, W - 0.1, 0.18, 0.34, dark, 4);
  for (const sy of [1, -1]) {
    P.box(L / 2, sy * (W / 2 - 0.3), 0.06, 0.34, 0.56, 0.72, [1, 0.95, 0.8], 2);
    P.box(-L / 2, sy * (W / 2 - 0.3), 0.06, 0.4, 0.62, 0.74, [1, 0.05, 0.04], 3);
  }
  return P.geometry();
}

const CAR_VERTEX = `
  attribute vec3 color; attribute float part; attribute vec3 tint; attribute float brake;
  varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor; varying float vPart; varying vec3 vTint; varying float vBrake;
  void main() {
    vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = p.xyz;
    vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    vColor = color; vPart = part; vTint = tint; vBrake = brake;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`;

const CAR_FRAGMENT = `
  uniform sampler2D uLight; uniform vec4 uLightBox; uniform float uMirror;
  varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor; varying float vPart; varying vec3 vTint; varying float vBrake;
  vec3 fogged(vec3 c, vec3 world) {
    float d = distance(world.xz, cameraPosition.xz);
    return mix(c, vec3(0.085, 0.08, 0.125), smoothstep(60.0, 230.0, d) * 0.95);
  }
  void main() {
    if (uMirror > 0.5 && vWorld.y > -0.02) discard;
    vec3 N = normalize(vNormal);
    if (uMirror > 0.5) N.y = -N.y;
    float part = floor(vPart + 0.5);
    vec2 game = vec2(vWorld.x, -vWorld.z);
    vec3 t = texture2D(uLight, (game - uLightBox.xy) / uLightBox.zw).rgb;
    vec3 L = t * t * 3.0;
    vec3 V = normalize(cameraPosition - vWorld);
    float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0);
    vec3 c; vec3 emissive = vec3(0.0);
    vec3 amb = vec3(0.02, 0.028, 0.055);
    if (part < 0.5) { vec3 base = vTint * 0.55; c = base * (amb * 4.0 + L * 3.2) + rim * (vec3(0.05, 0.06, 0.1) + L * 0.6) + vec3(0.03) * max(N.y, 0.0) * base; }
    else if (part < 1.5) { c = vec3(0.01, 0.014, 0.025) + rim * (vec3(0.06, 0.08, 0.14) + L * 0.8); }
    else if (part < 2.5) { emissive = vec3(1.0, 0.92, 0.75) * 2.6; c = vec3(0.0); }
    else if (part < 3.5) { emissive = vec3(1.0, 0.06, 0.04) * (1.4 + vBrake * 2.4); c = vec3(0.0); }
    else { c = vColor * (amb * 3.0 + L * 1.5); }
    gl_FragColor = vec4(fogged(c + emissive, vWorld), 1.0);
  }`;

const CONE_FRAGMENT = `
  varying vec2 vUv; varying float vAlpha;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;                       // x a lo largo (0 = coche), y a lo ancho
    float along = vUv.x;
    float width = mix(0.18, 1.0, along);
    float cone = smoothstep(1.0, 0.0, abs(p.y) / width) * smoothstep(1.0, 0.1, along) * smoothstep(0.0, 0.06, along);
    float a = cone * cone * vAlpha;
    gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * a * 0.32, 1.0);
  }`;

export class TrafficView {
  readonly group = new Group();     // lo que se refleja en el suelo mojado
  readonly overlay = new Group();   // lo que no se refleja
  private readonly meshes: InstancedMesh[] = [];
  private readonly tints: InstancedBufferAttribute[] = [];
  private readonly brakes: InstancedBufferAttribute[] = [];
  private readonly cone: Mesh;
  private readonly coneAlpha: InstancedBufferAttribute;
  private readonly lamps: InstancedMesh;
  private readonly lampColor: InstancedBufferAttribute;
  private readonly m = new Matrix4();
  private readonly color = new Color();
  private readonly count = [0, 0, 0];

  constructor(private readonly city: CityData, private readonly heads: SignalHead[], shared: SharedUniforms, light: { value: Texture }, box: { value: [number, number, number, number] }, capacity = 40) {
    for (let model = 0; model < 3; model++) {
      const g = carGeometry(model);
      const tint = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3), brake = new InstancedBufferAttribute(new Float32Array(capacity), 1);
      g.setAttribute('tint', tint); g.setAttribute('brake', brake);
      const mesh = new InstancedMesh(g, new ShaderMaterial({
        uniforms: { uLight: light, uLightBox: box, uMirror: shared.uMirror }, vertexShader: CAR_VERTEX, fragmentShader: CAR_FRAGMENT,
      }), capacity);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.meshes.push(mesh); this.tints.push(tint); this.brakes.push(brake);
      this.group.add(mesh);
    }
    // Conos de luz de los faros sobre la calzada.
    const quad = new PlaneGeometry(1, 1);
    quad.rotateX(-Math.PI / 2);
    quad.translate(0.5, 0, 0);
    this.coneAlpha = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    quad.setAttribute('alpha', this.coneAlpha);
    const cones = new InstancedMesh(quad, new ShaderMaterial({
      vertexShader: `attribute float alpha; varying vec2 vUv; varying float vAlpha; void main() { vUv = uv; vAlpha = alpha; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: CONE_FRAGMENT, transparent: true, blending: AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), capacity);
    cones.frustumCulled = false;
    cones.count = 0;
    cones.renderOrder = 4;
    this.cone = cones;
    this.overlay.add(cones);
    // Luces de los semáforos: tres por cabeza, con el color según el ciclo.
    const lampGeo = new PlaneGeometry(0.2, 0.2);
    this.lampColor = new InstancedBufferAttribute(new Float32Array(heads.length * 3 * 3), 3);
    lampGeo.setAttribute('aColor', this.lampColor);
    this.lamps = new InstancedMesh(lampGeo, new ShaderMaterial({
      vertexShader: `attribute vec3 aColor; varying vec3 vC; varying vec3 vWorld; void main() { vC = aColor; vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0); vWorld = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
      fragmentShader: `varying vec3 vC; varying vec3 vWorld; void main() { float d = distance(vWorld.xz, cameraPosition.xz); gl_FragColor = vec4(mix(vC, vec3(0.085, 0.08, 0.125), smoothstep(60.0, 230.0, d) * 0.95), 1.0); }`,
      side: DoubleSide,
    }), heads.length * 3);
    this.lamps.frustumCulled = false;
    heads.forEach((h, k) => {
      const angle = Math.atan2(h.nx, -h.ny);
      for (let l = 0; l < 3; l++) {
        this.m.makeRotationY(angle);
        this.m.setPosition(h.x, h.z + 0.28 - l * 0.3, -h.y);
        this.lamps.setMatrixAt(k * 3 + l, this.m);
      }
    });
    this.lamps.instanceMatrix.needsUpdate = true;
    this.group.add(this.lamps);
  }

  update(traffic: Traffic | null): void {
    // Semáforos.
    const lc = this.lampColor.array as Float32Array;
    this.heads.forEach((h, k) => {
      const st = signalState(this.city.intersections[h.it]!, h.axis, traffic?.time ?? 0);
      const on = st === 'red' ? 0 : st === 'yellow' ? 1 : 2;
      const base: V3[] = [[1.5, 0.1, 0.07], [1.5, 0.95, 0.12], [0.15, 1.6, 0.6]];
      for (let l = 0; l < 3; l++) {
        const f = l === on ? 1.4 : 0.05;
        lc[(k * 3 + l) * 3] = base[l]![0] * f; lc[(k * 3 + l) * 3 + 1] = base[l]![1] * f; lc[(k * 3 + l) * 3 + 2] = base[l]![2] * f;
      }
    });
    this.lampColor.needsUpdate = true;
    if (!traffic) return;
    this.count[0] = this.count[1] = this.count[2] = 0;
    let n = 0;
    for (const c of traffic.cars) {
      const model = c.model, idx = this.count[model]!++;
      this.m.makeRotationY(c.heading);
      this.m.setPosition(c.x, 0.16, -c.y);
      this.meshes[model]!.setMatrixAt(idx, this.m);
      this.color.setHSL(c.color, c.color > 0.7 ? 0.0 : 0.55, c.color > 0.7 ? 0.8 : 0.45);
      const t = this.tints[model]!.array as Float32Array;
      t[idx * 3] = this.color.r; t[idx * 3 + 1] = this.color.g; t[idx * 3 + 2] = this.color.b;
      (this.brakes[model]!.array as Float32Array)[idx] = c.braking ? 1 : 0;
      n++;
    }
    for (let k = 0; k < 3; k++) {
      const mesh = this.meshes[k]!;
      mesh.count = this.count[k]!;
      mesh.instanceMatrix.needsUpdate = true;
      this.tints[k]!.needsUpdate = true; this.brakes[k]!.needsUpdate = true;
    }
    void n;
    this.updateCones(traffic);
  }

  private updateCones(traffic: Traffic): void {
    const a = this.coneAlpha.array as Float32Array;
    const mat = new Matrix4(), rot = new Matrix4();
    traffic.cars.forEach((c, i) => {
      rot.makeRotationY(c.heading);
      mat.makeScale(15, 1, 7.5);
      mat.premultiply(rot);
      mat.setPosition(c.x + Math.cos(c.heading) * 2.2, 0.03, -(c.y + Math.sin(c.heading) * 2.2));
      (this.cone as InstancedMesh).setMatrixAt(i, mat);
      a[i] = 1;
    });
    (this.cone as InstancedMesh).count = traffic.cars.length;
    (this.cone as InstancedMesh).instanceMatrix.needsUpdate = true;
    this.coneAlpha.needsUpdate = true;
  }
}
