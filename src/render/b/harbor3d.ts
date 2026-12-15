/** Puerto en tres dimensiones: geometría con luz cocida (tools/art/harbor3d.py), suelo mojado y agua. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Mesh, NoColorSpace,
  PlaneGeometry, type Scene, ShaderMaterial, type Texture, Vector2, Vector3,
} from 'three';
import type { TrackData } from '../../core/track';
import data from '../../data/tracks/harbor3d.json';

/** Niebla de distancia: casi nada se nota con la cámara aérea, y esconde el final del mundo con la de persecución. */
const FOG_CHUNK = `
  vec3 fogged(vec3 c, vec3 world) {
    float d = distance(world.xz, cameraPosition.xz);
    return mix(c, vec3(0.085, 0.08, 0.125), smoothstep(55.0, 175.0, d) * 0.94);
  }`;

export interface SharedUniforms {
  uTime: { value: number };
  /** Coche en coordenadas de Three (x, z), su dirección y si está frenando. */
  uCar: { value: Vector2 };
  uDir: { value: Vector2 };
  uBrake: { value: number };
  /** 1 durante la pasada de reflejo. */
  uMirror: { value: number };
}

export const sharedUniforms = (): SharedUniforms => ({
  uTime: { value: 0 }, uCar: { value: new Vector2() }, uDir: { value: new Vector2(1, 0) }, uBrake: { value: 0 }, uMirror: { value: 0 },
});

const VERTEX = `
  #ifdef TEXTURED
    varying vec2 vUv;
  #else
    attribute vec4 color;
    varying vec3 vColor;
  #endif
  varying vec3 vWorld;
  void main() {
    #ifdef TEXTURED
      vUv = uv;
    #else
      vColor = color.rgb;
    #endif
    vec4 p = modelMatrix * vec4(position, 1.0);
    vWorld = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`;

const FRAGMENT = `
  #ifdef TEXTURED
    uniform sampler2D uMap;
    varying vec2 vUv;
  #else
    varying vec3 vColor;
  #endif
  uniform vec2 uCar, uDir; uniform float uBrake, uMirror;
  varying vec3 vWorld;
  ${FOG_CHUNK}
  void main() {
    if (uMirror > 0.5) {
      if (vWorld.y > -0.02) discard;            // en el espejo solo vale lo que queda bajo el suelo
    } else if (vWorld.y > 1.3) {
      // Lo que se interpone entre la cámara y el coche se vuelve translúcido (tramado).
      vec2 ground = cameraPosition.xz + (vWorld.xz - cameraPosition.xz) * cameraPosition.y / max(cameraPosition.y - vWorld.y, 1.0);
      float keep = 0.28 + 0.72 * smoothstep(1.8, 3.6, distance(ground, uCar));
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (dither > keep) discard;
    }
    #ifdef TEXTURED
      vec3 c = texture2D(uMap, vUv).rgb;
    #else
      vec3 c = vColor;
    #endif
    // Los faros y los pilotos iluminan el decorado al pasar.
    float height = uMirror > 0.5 ? -vWorld.y : vWorld.y;
    vec2 rel = vWorld.xz - uCar;
    // Más allá de 18,4 m ni los faros ni los pilotos llegan: se evita todo el cálculo (mismo resultado).
    if (dot(rel, rel) < 340.0) {
      float forward = dot(rel, uDir);
      float side = abs(rel.x * uDir.y - rel.y * uDir.x);
      float head = smoothstep(1.8, 3.5, forward) * smoothstep(17.0, 5.0, forward) * smoothstep(1.6 + forward * 0.3, 0.3, side)
                 * smoothstep(4.0, 0.6, height);
      c += head * (c * vec3(1.3, 1.5, 1.9) + vec3(0.025, 0.032, 0.045));
      float tail = smoothstep(4.5, 1.0, length(rel + uDir * 2.6)) * smoothstep(2.5, 0.3, height);
      c += tail * (0.45 + 0.9 * uBrake) * (c * vec3(1.2, 0.1, 0.12) + vec3(0.07, 0.0, 0.008));
    }
    gl_FragColor = vec4(fogged(c, vWorld), 1.0);
  }`;

function envMaterial(shared: SharedUniforms, map?: Texture): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...(shared as unknown as Record<string, { value: unknown }>), ...(map ? { uMap: { value: map } } : {}) },
    defines: map ? { TEXTURED: 1 } : {},
    vertexShader: VERTEX, fragmentShader: FRAGMENT, side: DoubleSide,
  });
}

export async function loadHarbor3d(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No se pudo cargar ${url} (${response.status})`);
  return response.arrayBuffer();
}

interface Section { kind: string; vertices: number; indices: number; position: number; uv?: number; color?: number; index: number; wide: boolean }

/**
 * Une las secciones del archivo en unas pocas mallas (tipo × zona): la imagen es idéntica,
 * pero cada llamada de dibujo que se ahorra son dos menos por fotograma (escena y reflejo).
 * Quedan zonas, no una sola malla, para que lo que está fuera de cámara siga descartándose.
 */
export function buildGeometry(buffer: ArrayBuffer, base: Texture, shared: SharedUniforms): Group {
  const group = new Group();
  const colored = envMaterial(shared);
  const textured = envMaterial(shared, base);
  const sections = data.sections as Section[];
  const zoneOf = (s: Section): string => {
    const p = new Int16Array(buffer, s.position, s.vertices * 4);
    let x = 0, z = 0;
    for (let i = 0; i < s.vertices; i++) { x += p[i * 4]!; z += p[i * 4 + 2]!; }
    x = (x / s.vertices) * data.unit;
    z = (z / s.vertices) * data.unit;
    return `${s.kind}:${x < -21 ? 0 : x < 21 ? 1 : 2}:${z < 4 ? 0 : 1}`;
  };
  const zones = new Map<string, Section[]>();
  for (const s of sections) {
    const key = zoneOf(s);
    const list = zones.get(key);
    if (list) list.push(s); else zones.set(key, [s]);
  }
  for (const list of zones.values()) {
    const first = list[0]!;
    const hasUv = first.uv !== undefined;
    let vertices = 0, indices = 0;
    for (const s of list) { vertices += s.vertices; indices += s.indices; }
    const position = new Int16Array(vertices * 4);
    const uv = hasUv ? new Uint16Array(vertices * 2) : null;
    const color = hasUv ? null : new Uint8Array(vertices * 4);
    const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    let v = 0, n = 0;
    for (const s of list) {
      position.set(new Int16Array(buffer, s.position, s.vertices * 4), v * 4);
      if (uv) uv.set(new Uint16Array(buffer, s.uv!, s.vertices * 2), v * 2);
      if (color) color.set(new Uint8Array(buffer, s.color!, s.vertices * 4), v * 4);
      const source = s.wide ? new Uint32Array(buffer, s.index, s.indices) : new Uint16Array(buffer, s.index, s.indices);
      for (let i = 0; i < s.indices; i++) index[n + i] = source[i]! + v;
      v += s.vertices;
      n += s.indices;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new InterleavedBufferAttribute(new InterleavedBuffer(position, 4), 3, 0));
    if (uv) g.setAttribute('uv', new BufferAttribute(uv, 2, true));
    if (color) g.setAttribute('color', new BufferAttribute(color, 4, true));
    g.setIndex(new BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const mesh = new Mesh(g, hasUv ? textured : colored);
    mesh.scale.setScalar(data.unit);
    mesh.matrixAutoUpdate = false; // no se mueve nunca
    mesh.updateMatrix();
    group.add(mesh);
  }
  return group;
}

/** Suelo y agua: la misma imagen que la versión A, con reflejo plano de la escena en lo mojado. */
export function createGround(scene: Scene, track: TrackData, base: Texture, mask: Texture, shared: SharedUniforms,
  reflection: { uReflection: { value: Texture | null }; uResolution: { value: Vector2 } }): Mesh[] {
  const [x0, y0, x1, y1] = track.bounds as [number, number, number, number];
  const material = (water: boolean) => new ShaderMaterial({
    uniforms: { uBase: { value: base }, uMask: { value: mask }, uTime: shared.uTime, ...reflection },
    defines: water ? { WATER: 1 } : {},
    vertexShader: `
      varying vec2 vUv; varying vec2 vWorld;
      void main() {
        vUv = uv;
        vec4 p = modelMatrix * vec4(position, 1.0);
        vWorld = vec2(p.x, -p.z);
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      uniform sampler2D uBase, uMask, uReflection; uniform float uTime; uniform vec2 uResolution;
      varying vec2 vUv; varying vec2 vWorld;
      ${FOG_CHUNK}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
      }
      void main() {
        vec2 p = vWorld;
        vec2 wave = vec2(sin(p.y * 2.1 + uTime * 1.3) + sin(p.x * 1.3 - uTime),
                         cos(p.x * 1.7 + uTime * 0.9) + sin(p.y * 1.1 + uTime * 0.6));
        #ifdef WATER
          float water = 1.0; float wet = 0.8;
        #else
          float water = 0.0; float wet = texture2D(uMask, vUv + wave * 0.00012).r;
        #endif
        vec3 c = texture2D(uBase, vUv + wave * water * 0.0007).rgb;
        float g = sin(dot(p, vec2(1.9, 0.7)) + uTime * 1.1 + wave.x) * sin(dot(p, vec2(-0.8, 2.3)) - uTime * 0.7 + wave.y);
        float pool = smoothstep(0.55, 0.9, wet);
        c += water * smoothstep(0.78, 1.0, g) * vec3(0.035, 0.085, 0.12);
        float rim = water > 0.5 ? 0.0 : clamp((wet - texture2D(uMask, vUv + vec2(-0.0011, 0.0016)).r) * 1.7, 0.0, 1.0);
        c += rim * vec3(0.05, 0.065, 0.09);

        // Reflejo: se estira en vertical y se rompe con el grano del asfalto o con las olas.
        vec2 uv = gl_FragCoord.xy / uResolution;
        vec2 ripple = vec2(noise(p * 2.3 + water * uTime) - 0.5, noise(p * 2.3 + 17.0 - water * uTime) - 0.5);
        ripple *= mix(0.012, 0.0025, pool) + water * 0.012;
        float blur = mix(0.016, 0.0035, pool);
        vec3 r = texture2D(uReflection, uv + ripple).rgb * 0.36;
        r += texture2D(uReflection, uv + ripple + vec2(0.0, blur)).rgb * 0.22;
        r += texture2D(uReflection, uv + ripple - vec2(0.0, blur)).rgb * 0.22;
        r += texture2D(uReflection, uv + ripple + vec2(0.0, blur * 2.4)).rgb * 0.1;
        r += texture2D(uReflection, uv + ripple - vec2(0.0, blur * 2.4)).rgb * 0.1;
        float strength = clamp(0.05 + 0.3 * wet + 0.55 * pool + water * 0.15, 0.0, 0.85);
        c = c * (1.0 - 0.22 * pool) + r * strength;
        gl_FragColor = vec4(fogged(c, vec3(vWorld.x, 0.0, -vWorld.y)), 1.0);
      }`,
  });
  const quay = data.quay;
  const piece = (from: number, to: number, height: number, water: boolean) => {
    const g = new PlaneGeometry(x1 - x0, to - from);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, (from - y0 + uv.getY(i) * (to - from)) / (y1 - y0));
    const m = new Mesh(g, material(water));
    m.rotation.x = -Math.PI / 2;
    m.position.set((x0 + x1) / 2, height, -(from + to) / 2);
    scene.add(m);
    return m;
  };
  // Fuera del recinto: mar al sur y explanada oscura al resto, hasta donde la niebla lo traga.
  const outer = (height: number, land: boolean) => {
    const m = new Mesh(new PlaneGeometry(900, 900), new ShaderMaterial({
      uniforms: { uReflection: reflection.uReflection, uResolution: reflection.uResolution, uTime: shared.uTime },
      defines: land ? { LAND: 1 } : {},
      vertexShader: `varying vec3 vWorld; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vWorld = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
      fragmentShader: `
        uniform sampler2D uReflection; uniform vec2 uResolution; uniform float uTime;
        varying vec3 vWorld;
        ${FOG_CHUNK}
        void main() {
          vec2 uv = gl_FragCoord.xy / uResolution;
          float w = sin(vWorld.x * 0.9 + uTime * 1.2) * sin(vWorld.z * 1.3 - uTime * 0.8);
          #ifdef LAND
            vec3 c = vec3(0.022, 0.026, 0.036);
            float k = 0.14;
            vec2 rip = vec2(w * 0.004, 0.0);
          #else
            vec3 c = vec3(0.012, 0.03, 0.045);
            float k = 0.5;
            vec2 rip = vec2(w * 0.012, w * 0.006);
          #endif
          c += texture2D(uReflection, uv + rip).rgb * k;
          gl_FragColor = vec4(fogged(c, vWorld), 1.0);
        }`,
      polygonOffset: true, polygonOffsetFactor: land ? 4 : 0, polygonOffsetUnits: land ? 4 : 0,
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, height, land ? -(quay + 450) : 0);
    scene.add(m);
    return m;
  };
  return [piece(quay, y1, 0, false), piece(y0, quay - 0.4, data.water, true), outer(data.water - 0.3, false), outer(-0.08, true)];
}

/** Halos de las farolas: se ven en el aire y, sobre todo, estirados en el suelo mojado. */
export function createHalos(track: TrackData, shared: SharedUniforms): Mesh {
  const n = track.lamps.length;
  const centre = new Float32Array(n * 3), color = new Float32Array(n * 3), size = new Float32Array(n);
  track.lamps.forEach((l, i) => {
    const c = new Color().setStyle(l.color, NoColorSpace);
    const at = new Vector3(l.x, l.z, -l.y);
    centre.set([at.x, at.y, at.z], i * 3);
    color.set([c.r, c.g, c.b], i * 3);
    size[i] = 1.4 + Math.min(1.2, l.power) * 2.2;
  });
  const quad = new PlaneGeometry(1, 1);
  const g = new InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  g.setAttribute('iCentre', new InstancedBufferAttribute(centre, 3));
  g.setAttribute('iColor', new InstancedBufferAttribute(color, 3));
  g.setAttribute('iSize', new InstancedBufferAttribute(size, 1));
  const mesh = new Mesh(g, new ShaderMaterial({
    uniforms: { uMirror: shared.uMirror },
    vertexShader: `
      attribute vec3 iCentre; attribute vec3 iColor; attribute float iSize;
      uniform float uMirror;
      varying vec2 vLocal; varying vec3 vColor;
      void main() {
        vLocal = position.xy * 2.0; vColor = iColor;
        vec3 centre = iCentre;
        if (uMirror > 0.5) centre.y = -centre.y;
        vec4 mv = viewMatrix * vec4(centre, 1.0);
        // En el espejo se estira en vertical, como las luces sobre asfalto mojado.
        mv.xy += position.xy * iSize * (uMirror > 0.5 ? vec2(0.75, 2.3) : vec2(1.0));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uMirror;
      varying vec2 vLocal; varying vec3 vColor;
      void main() {
        float d = max(0.0, 1.0 - dot(vLocal, vLocal));
        float a = d * d * d * (uMirror > 0.5 ? 0.85 : 0.34);
        gl_FragColor = vec4(vColor * a + vec3(d * d * d * d * d * d * d * d) * (uMirror > 0.5 ? 0.18 : 0.2), 1.0);
      }`,
    transparent: true, blending: AdditiveBlending, depthWrite: false,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return mesh;
}
