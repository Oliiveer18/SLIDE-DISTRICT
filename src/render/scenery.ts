/** Escenario pre-renderizado, capa elevada con paralaje y reflejos en el asfalto mojado. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute,
  InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, PlaneGeometry, type Scene,
  ShaderMaterial, type Texture, TextureLoader, Vector2,
} from 'three';
import type { Lamp, TrackData } from '../core/track';
import type { CarState } from '../core/vehicle';
import overhead from '../data/tracks/harbor_over.json';

const CAMERA_HEIGHT = 34; // altura de la cámara virtual para situar los reflejos
const PARALLAX = 0.06;

export async function loadRaw(url: string, anisotropy = 4): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(url);
  t.colorSpace = NoColorSpace; // ya vienen en sRGB y se copian tal cual a la pantalla
  t.anisotropy = anisotropy;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  return t;
}

/** Lectura en CPU de la máscara (R = humedad, G = agua) para que el coche reaccione a los charcos. */
export class WetMap {
  private readonly data: Uint8ClampedArray;
  private readonly w: number;
  private readonly h: number;

  constructor(image: HTMLImageElement, private readonly bounds: number[]) {
    this.w = image.width;
    this.h = image.height;
    const c = document.createElement('canvas');
    c.width = this.w;
    c.height = this.h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    this.data = ctx.getImageData(0, 0, this.w, this.h).data;
  }

  at(x: number, y: number): number {
    const [x0, y0, x1, y1] = this.bounds as [number, number, number, number];
    const i = Math.floor(((x - x0) / (x1 - x0)) * this.w);
    const j = Math.floor(((y1 - y) / (y1 - y0)) * this.h);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return 0;
    return this.data[(j * this.w + i) * 4]! / 255;
  }
}

const MAX_REFLECTIONS = 40;

export class Scenery {
  private readonly uniforms: { uTime: { value: number } } = { uTime: { value: 0 } };
  private readonly over: Mesh;
  private readonly overCar = new Vector2();
  private readonly centers = new Float32Array(MAX_REFLECTIONS * 2);
  private readonly axes = new Float32Array(MAX_REFLECTIONS * 4); // dirX, dirY, largo, ancho
  private readonly colors = new Float32Array(MAX_REFLECTIONS * 3);
  private readonly reflGeometry = new InstancedBufferGeometry();
  private readonly lampColors: Color[];

  constructor(scene: Scene, private readonly track: TrackData, base: Texture, mask: Texture, overTex: Texture) {
    const [x0, y0, x1, y1] = track.bounds as [number, number, number, number];
    const w = x1 - x0, h = y1 - y0;
    const bounds = new Float32Array([x0, y0, w, h]);
    this.lampColors = track.lamps.map((l) => new Color().setStyle(l.color, NoColorSpace));

    const ground = new Mesh(new PlaneGeometry(w, h), new ShaderMaterial({
      uniforms: { uBase: { value: base }, uMask: { value: mask }, uTime: this.uniforms.uTime },
      vertexShader: `
        varying vec2 vUv; varying vec2 vWorld;
        void main() {
          vUv = uv;
          vec4 p = modelMatrix * vec4(position, 1.0);
          vWorld = vec2(p.x, -p.z);
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
      fragmentShader: `
        uniform sampler2D uBase; uniform sampler2D uMask; uniform float uTime;
        varying vec2 vUv; varying vec2 vWorld;
        void main() {
          float water = texture2D(uMask, vUv).g;
          vec2 p = vWorld;
          vec2 wave = vec2(sin(p.y * 2.1 + uTime * 1.3) + sin(p.x * 1.3 - uTime),
                           cos(p.x * 1.7 + uTime * 0.9) + sin(p.y * 1.1 + uTime * 0.6));
          vec3 c = texture2D(uBase, vUv + wave * water * 0.0007).rgb;
          float g = sin(dot(p, vec2(1.9, 0.7)) + uTime * 1.1 + wave.x) * sin(dot(p, vec2(-0.8, 2.3)) - uTime * 0.7 + wave.y);
          c += water * smoothstep(0.78, 1.0, g) * vec3(0.035, 0.085, 0.12);
          // Charcos: reflejan el cielo, con un filo de luz en el borde y ondas lentas.
          float wet = texture2D(uMask, vUv + wave * 0.00012).r;
          float pool = smoothstep(0.55, 0.9, wet);
          float rim = clamp((wet - texture2D(uMask, vUv + vec2(-0.0011, 0.0016)).r) * 1.7, 0.0, 1.0);
          float sheen = 0.5 + 0.5 * sin(p.x * 0.55 + p.y * 0.9 + wave.x * 0.8);
          c += pool * vec3(0.010, 0.022, 0.044) * (0.6 + sheen) + rim * vec3(0.075, 0.095, 0.13);
          c += pool * smoothstep(0.86, 1.0, g) * vec3(0.03, 0.05, 0.075);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2);
    ground.renderOrder = 0;
    scene.add(ground);

    // Reflejos: un quad alargado por cada luz, visible solo donde el suelo está mojado.
    const quad = new PlaneGeometry(1, 1);
    this.reflGeometry.index = quad.index;
    this.reflGeometry.setAttribute('position', quad.getAttribute('position'));
    for (const [name, array, size] of [['iCenter', this.centers, 2], ['iAxis', this.axes, 4], ['iColor', this.colors, 3]] as const) {
      const a = new InstancedBufferAttribute(array, size);
      a.setUsage(DynamicDrawUsage);
      this.reflGeometry.setAttribute(name, a);
    }
    const reflections = new Mesh(this.reflGeometry, new ShaderMaterial({
      uniforms: { uMask: { value: mask }, uBounds: { value: bounds }, uTime: this.uniforms.uTime },
      vertexShader: `
        attribute vec2 iCenter; attribute vec4 iAxis; attribute vec3 iColor;
        varying vec2 vLocal; varying vec2 vWorld; varying vec3 vColor;
        void main() {
          vec2 dir = iAxis.xy, side = vec2(-dir.y, dir.x);
          vec2 p = iCenter + dir * position.x * iAxis.z + side * position.y * iAxis.w;
          vLocal = position.xy * 2.0; vWorld = p; vColor = iColor;
          gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.006, -p.y, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uMask; uniform float uBounds[4]; uniform float uTime;
        varying vec2 vLocal; varying vec2 vWorld; varying vec3 vColor;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
        }
        void main() {
          vec2 uv = (vWorld - vec2(uBounds[0], uBounds[1])) / vec2(uBounds[2], uBounds[3]);
          vec2 m = texture2D(uMask, uv).rg;
          float wet = max(m.r, m.g * 0.7);
          if (wet < 0.03) discard;
          float rip = noise(vWorld * 1.6 + m.g * uTime) - 0.5;
          vec2 q = vLocal + vec2(rip * 0.08, rip * 0.26 * (0.4 + m.g));
          float halo = max(0.0, 1.0 - dot(q, q));
          float core = max(0.0, 1.0 - q.y * q.y * 7.0 - q.x * q.x * 1.6);
          float sharp = smoothstep(0.55, 0.95, m.r) + m.g * 0.6;
          float grain = 0.9 + 0.2 * noise(vWorld * 7.0);
          float a = (halo * halo * 0.16 * wet + core * core * (0.42 * sharp + 0.07 * wet)) * grain;
          gl_FragColor = vec4(vColor * a, 1.0);
        }`,
      transparent: true, blending: AdditiveBlending, depthWrite: false,
    }));
    reflections.frustumCulled = false;
    reflections.renderOrder = 1;
    scene.add(reflections);

    this.over = this.createOverhead(overTex);
    scene.add(this.over);
  }

  private createOverhead(texture: Texture): Mesh {
    const [x0, y0, x1, y1] = this.track.bounds as [number, number, number, number];
    const [sw, sh] = overhead.source as [number, number];
    const [aw, ah] = overhead.atlas as [number, number];
    const T = overhead.tile;
    const pos: number[] = [], uv: number[] = [], index: number[] = [];
    overhead.tiles.forEach((t, n) => {
      const [sx, sy, ax, ay] = t as [number, number, number, number];
      const wx0 = x0 + (sx / sw) * (x1 - x0), wx1 = x0 + (Math.min(sx + T, sw) / sw) * (x1 - x0);
      const wy0 = y1 - (sy / sh) * (y1 - y0), wy1 = y1 - (Math.min(sy + T, sh) / sh) * (y1 - y0);
      const tw = Math.min(T, sw - sx), th = Math.min(T, sh - sy);
      pos.push(wx0, 0, -wy0, wx1, 0, -wy0, wx1, 0, -wy1, wx0, 0, -wy1);
      const u0 = ax / aw, u1 = (ax + tw) / aw, v0 = 1 - ay / ah, v1 = 1 - (ay + th) / ah;
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      const b = n * 4;
      index.push(b, b + 2, b + 1, b, b + 3, b + 2);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(index);
    texture.minFilter = LinearFilter; // atlas: sin mipmaps para que no sangren las celdas
    texture.generateMipmaps = false;
    const mesh = new Mesh(g, new ShaderMaterial({
      uniforms: { uMap: { value: texture }, uCar: { value: this.overCar } },
      vertexShader: `
        varying vec2 vUv; varying vec2 vWorld;
        void main() {
          vUv = uv;
          vec4 p = modelMatrix * vec4(position, 1.0);
          vWorld = vec2(p.x, -p.z);
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
      fragmentShader: `
        uniform sampler2D uMap; uniform vec2 uCar;
        varying vec2 vUv; varying vec2 vWorld;
        void main() {
          vec4 c = texture2D(uMap, vUv);
          if (c.a < 0.01) discard;
          c.a *= 0.22 + 0.78 * smoothstep(2.2, 5.5, distance(vWorld, uCar));
          gl_FragColor = c;
        }`,
      transparent: true, depthWrite: false, depthTest: false,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    mesh.position.y = 6;
    return mesh;
  }

  update(time: number, car: CarState, camX: number, camY: number, viewW: number, viewH: number): void {
    this.uniforms.uTime.value = time;
    this.overCar.set(car.x, car.y);
    // Perspectiva de una capa elevada: se escala alrededor del punto que mira la cámara.
    this.over.scale.set(1 + PARALLAX, 1, 1 + PARALLAX);
    this.over.position.set(-camX * PARALLAX, 6, camY * PARALLAX);

    let n = 0;
    const add = (x: number, y: number, dx: number, dy: number, long: number, wide: number, r: number, g: number, b: number) => {
      if (n >= MAX_REFLECTIONS) return;
      this.centers.set([x, y], n * 2);
      this.axes.set([dx, dy, long, wide], n * 4);
      this.colors.set([r, g, b], n * 3);
      n++;
    };
    const lamp = (l: Lamp, i: number) => {
      const k = l.z / (l.z + CAMERA_HEIGHT);
      const x = l.x + (camX - l.x) * k, y = l.y + (camY - l.y) * k;
      if (Math.abs(x - camX) > viewW / 2 + 5 || Math.abs(y - camY) > viewH / 2 + 5) return;
      const dx = camX - l.x, dy = camY - l.y;
      const d = Math.hypot(dx, dy);
      const c = this.lampColors[i]!;
      const p = Math.min(1.2, 0.35 + l.power * 0.75);
      add(x, y, d > 0.5 ? dx / d : 0, d > 0.5 ? dy / d : 1, 4.5 + Math.min(6, d * 0.22), 2.3, c.r * p, c.g * p, c.b * p);
    };
    const ch = Math.cos(car.heading), sh = Math.sin(car.heading);
    const onCar = (forward: number, side: number, long: number, wide: number, r: number, g: number, b: number) =>
      add(car.x + ch * forward - sh * side, car.y + sh * forward + ch * side, ch, sh, long, wide, r, g, b);
    onCar(5.2, 0.55, 6.5, 0.9, 0.34, 0.42, 0.55);
    onCar(5.2, -0.55, 6.5, 0.9, 0.34, 0.42, 0.55);
    onCar(-3.7, 0.55, 3.6, 0.8, 0.75, 0.04, 0.08);
    onCar(-3.7, -0.55, 3.6, 0.8, 0.75, 0.04, 0.08);
    this.track.lamps.forEach(lamp);
    this.reflGeometry.instanceCount = n;
    for (const name of ['iCenter', 'iAxis', 'iColor']) this.reflGeometry.getAttribute(name).needsUpdate = true;
  }
}
