/** Material único de la ciudad: asfalto mojado, pintura, aceras, fachadas con ventanas, rótulos y vegetación. */
import { DataTexture, ShaderMaterial, type Texture, Vector2 } from 'three';
import type { SharedUniforms } from '../b/harbor3d';

export const KIND = { asphalt: 0, paint: 1, paintYellow: 2, sidewalk: 3, curb: 4, facade: 5, roof: 6, sign: 7, metal: 8, glow: 9, foliage: 10, tactile: 12, grass: 13 } as const;

export interface CityUniforms {
  uLight: { value: Texture };
  uLightBox: { value: [number, number, number, number] }; // x0, y0, ancho, alto (en coordenadas del juego)
  uAtlas: { value: Texture };
  uReflection: { value: Texture | null };
  uResolution: { value: Vector2 };
}

const VERTEX = `
  attribute vec3 color;
  attribute vec4 info;
  varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor; varying vec2 vUv; varying vec4 vInfo;
  uniform float uMirror;
  void main() {
    vec4 p = modelMatrix * vec4(position, 1.0);
    vWorld = p.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vColor = color; vUv = uv; vInfo = info;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`;

const FRAGMENT = `
  uniform sampler2D uLight, uAtlas, uReflection;
  uniform vec4 uLightBox;
  uniform vec2 uResolution, uCar, uDir;
  uniform float uBrake, uMirror, uTime;
  varying vec3 vWorld; varying vec3 vNormal; varying vec3 vColor; varying vec2 vUv; varying vec4 vInfo;

  vec3 fogged(vec3 c, vec3 world) {
    float d = distance(world.xz, cameraPosition.xz);
    return mix(c, vec3(0.085, 0.08, 0.125), smoothstep(60.0, 230.0, d) * 0.95);
  }
  float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float hash31(vec3 q) { q = fract(q * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float box(vec2 p, vec2 lo, vec2 hi, vec2 aa) { vec2 s = smoothstep(lo - aa, lo + aa, p) * (1.0 - smoothstep(hi - aa, hi + aa, p)); return s.x * s.y; }

  vec3 windowTone(float h) {
    if (h < 0.55) return vec3(1.0, 0.62, 0.28);      // incandescente
    if (h < 0.78) return vec3(1.0, 0.86, 0.6);       // blanco cálido
    if (h < 0.9) return vec3(0.65, 0.95, 0.8);       // fluorescente verdoso
    return vec3(0.55, 0.7, 1.0);                     // pantalla azul
  }
  vec3 lightAt(vec2 gameXY) {
    vec2 uv = (gameXY - uLightBox.xy) / uLightBox.zw;
    vec3 t = texture2D(uLight, uv).rgb;
    return t * t * 3.0;
  }

  void main() {
    float kind = floor(vInfo.x + 0.5);
    vec3 N = normalize(vNormal);
    float height = uMirror > 0.5 ? -vWorld.y : vWorld.y;
    if (uMirror > 0.5) { if (vWorld.y > -0.02) discard; N.y = -N.y; }
    else if (kind == 5.0 && vWorld.y > 1.6) {
      // Lo que se interpone entre la cámara y el coche se vuelve translúcido (tramado).
      vec2 ground = cameraPosition.xz + (vWorld.xz - cameraPosition.xz) * cameraPosition.y / max(cameraPosition.y - vWorld.y, 1.0);
      float keep = 0.3 + 0.7 * smoothstep(2.5, 6.0, distance(ground, uCar));
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (dither > keep && distance(cameraPosition.xz, vWorld.xz) < 40.0) discard;
    }
    vec2 gp = vWorld.xz;
    vec2 game = vec2(vWorld.x, -vWorld.z);
    vec3 albedo = vColor;
    vec3 emissive = vec3(0.0);
    float wet = 0.0, pool = 0.0, gloss = 0.0;
    float gain = 5.5;           // exposición del suelo: las farolas son la única luz fuerte
    float up = 1.0;             // peso de la luz de la calle según altura

    if (kind < 0.5) {            // asfalto
      float n1 = vnoise(gp * 1.3), n2 = vnoise(gp * 6.5), n3 = vnoise(gp * 0.11 + 4.0);
      albedo *= 0.8 + 0.4 * n1 * (0.6 + 0.8 * n2);
      pool = smoothstep(0.52, 0.72, n3);
      wet = 0.55 + 0.45 * pool;
      albedo *= 1.0 - 0.28 * pool;
      gloss = 1.0;
    } else if (kind < 2.5) {     // pintura
      float worn = smoothstep(0.18, 0.55, vnoise(gp * 4.2) * 0.7 + vnoise(gp * 17.0) * 0.4);
      albedo = mix(vec3(0.05), albedo, 0.35 + 0.65 * worn);
      wet = 0.5; gloss = 0.7;
    } else if (kind < 3.5) {     // acera
      vec2 g = abs(fract(gp / 0.75 + 0.5) - 0.5);
      float seam = smoothstep(0.012, 0.035, min(g.x, g.y));
      albedo *= (0.78 + 0.22 * seam) * (0.85 + 0.3 * vnoise(gp * 3.0));
      wet = 0.32; gloss = 0.5;
    } else if (kind < 4.5) {     // bordillo
      albedo *= 0.85 + 0.3 * vnoise(gp * 5.0 + height);
      wet = 0.1;
    } else if (kind < 5.5) {     // fachada
      float seed = vInfo.y;
      float zi = floor(vInfo.z + 0.5);
      float shop = mod(zi, 2.0), type = floor(zi / 2.0);
      float hAbove = vInfo.w;     // altura total del edificio
      vec2 q = vUv;               // metros: x a lo largo de la pared, y en vertical
      vec2 aa = fwidth(q) * 0.7 + 1e-4;
      float stain = vnoise(vec2(q.x * 3.0, q.y * 0.16) + seed * 40.0);
      albedo *= (0.82 + 0.3 * vnoise(q * 1.4 + seed * 9.0)) * (1.0 - 0.22 * smoothstep(0.55, 0.9, stain) * smoothstep(1.0, 0.0, q.y / max(hAbove, 1.0)));
      float floorH = type > 1.5 ? 3.9 : 3.3;
      float fy = fract(q.y / floorH), fl = floor(q.y / floorH);
      float modW = type > 1.5 ? 1.8 : (type > 0.5 ? 2.6 : 3.1);
      float fx = fract(q.x / modW), cx = floor(q.x / modW);
      float lit = 0.0, win = 0.0, glow = 0.0;
      vec3 glass = vec3(0.012, 0.02, 0.034) + vec3(0.02, 0.03, 0.05) * smoothstep(0.0, 1.0, fy);
      vec3 inside = vec3(0.0);
      float litChance = 0.18 + 0.4 * fract(seed * 7.13);
      if (shop > 0.5 && q.y < 4.2) {            // escaparate: cristal continuo con luz interior
        float modS = 4.4; float sx = fract(q.x / modS), sc = floor(q.x / modS);
        win = box(vec2(sx, q.y / 4.2), vec2(0.04, 0.07), vec2(0.96, 0.86), aa / vec2(modS, 4.2));
        float on = step(hash31(vec3(sc, seed * 31.0, 3.0)), 0.8);
        vec3 tone = mix(vec3(1.0, 0.72, 0.4), vec3(0.8, 0.92, 1.0), step(0.6, hash31(vec3(sc, seed * 17.0, 9.0))));
        float wy = q.y / 4.2;
        float shelves = 0.45 + 0.55 * step(0.45, fract(wy * 4.0 + hash21(vec2(sc, seed)) * 0.5));
        float lights = smoothstep(0.76, 0.84, wy) * 1.1;
        inside = tone * (0.2 + 0.4 * shelves * smoothstep(0.0, 0.5, wy) + lights) * on * 0.75;
        float mull = smoothstep(0.0, 0.02, abs(sx - 0.5) - 0.012);
        win *= mull;
        glass = glass * 2.0;
        lit = on;
      } else if (shop > 0.5 && q.y < 6.2) {     // franja de rótulo sobre el escaparate
        albedo *= 0.6;
      } else if (type > 1.5) {                    // muro cortina
        win = box(vec2(fx, fy), vec2(0.04, 0.06), vec2(0.96, 0.94), aa / vec2(modW, floorH));
        win *= 1.0 - 0.5 * step(0.92, fy) ;
        float on = step(hash31(vec3(cx, fl, seed * 53.0)), litChance * 0.75);
        float shade = 0.5 + 0.5 * vnoise(vec2(cx * 0.7, fl * 0.9) + seed * 20.0);
        inside = windowTone(hash31(vec3(cx, fl, 5.0))) * on * (0.3 + shade * 0.6) * 0.85;
        glass = glass + vec3(0.02, 0.035, 0.07) * (0.4 + 0.6 * smoothstep(0.0, 1.0, q.y / max(hAbove, 1.0)));
        float bl = step(0.55, hash31(vec3(cx, fl, 21.0)));
        inside *= (0.2 + 0.8 * smoothstep(0.05, 0.95, fy)) * mix(1.0, 0.3 + 0.7 * step(0.5, fract(fx * 5.0)), bl);
        lit = on;
      } else if (type > 0.5) {                   // oficinas: ventana corrida
        win = box(vec2(fx, fy), vec2(0.0, 0.3), vec2(1.0, 0.78), aa / vec2(modW, floorH));
        float on = step(hash31(vec3(floor(q.x / (modW * 3.0)), fl, seed * 61.0)), litChance * 1.2);
        inside = mix(vec3(0.75, 0.95, 0.85), vec3(1.0, 0.8, 0.5), step(0.5, hash31(vec3(cx, fl, 8.0)))) * on * 0.7 * (0.5 + 0.8 * vnoise(vec2(cx, fl)));
        win *= smoothstep(0.0, 0.03, abs(fx - 0.5) - 0.0) + 0.0;
        lit = on;
        albedo *= 0.8 + 0.2 * smoothstep(0.3, 0.1, abs(fy - 0.54));
      } else {                                   // apartamentos: ventana + balcón
        win = box(vec2(fx, fy), vec2(0.17, 0.3), vec2(0.83, 0.84), aa / vec2(modW, floorH));
        float on = step(hash31(vec3(cx, fl, seed * 47.0)), litChance);
        float tv = step(0.88, hash31(vec3(cx, fl, 11.0)));
        float blind = 0.35 + 0.65 * smoothstep(0.45, 0.9, fy) ;
        inside = (windowTone(hash31(vec3(cx, fl, 2.0))) * 0.8 * blind * (0.4 + 0.8 * hash31(vec3(cx, fl, 7.0)))
                 + tv * vec3(0.2, 0.45, 1.0) * (0.6 + 0.4 * sin(uTime * 9.0 + cx * 3.0))) * on;
        float slab = box(vec2(fx, fy), vec2(0.0, 0.0), vec2(1.0, 0.12), aa / vec2(modW, floorH));
        float rail = box(vec2(fx, fy), vec2(0.1, 0.12), vec2(0.9, 0.3), aa / vec2(modW, floorH)) * 0.45 * step(0.5, hash31(vec3(cx, fl, 4.0)));
        float ac = box(vec2(fx, fy), vec2(0.72, 0.14), vec2(0.9, 0.27), aa / vec2(modW, floorH)) * step(0.62, hash31(vec3(cx, fl, 13.0)));
        albedo *= 1.0 - 0.45 * slab - 0.35 * rail - 0.6 * ac;
        lit = on;
      }
      vec3 frame = albedo * 0.45;
      vec3 winColor = glass + inside;
      albedo = mix(albedo, frame, win * 0.5);
      emissive = winColor * win;
      albedo = mix(albedo, vec3(0.01), win * (1.0 - lit) * 0.6);
      gain = 2.3;
      up = exp(-max(q.y, 0.0) / 6.0);
      wet = 0.0;
    } else if (kind < 6.5) {     // azotea
      albedo *= 0.8 + 0.4 * vnoise(gp * 0.8);
      up = 0.35;
    } else if (kind < 7.5) {     // rótulo de neón
      vec4 a = texture2D(uAtlas, vUv);
      emissive = a.rgb * (1.5 + vInfo.z) * (0.92 + 0.08 * sin(uTime * 7.0 + vInfo.y * 80.0));
      albedo = vec3(0.02) + a.rgb * 0.05;
      if (a.a < 0.04 && vInfo.w < 0.5) { albedo = vec3(0.015); emissive = vec3(0.0); }
      gain = 0.0;
    } else if (kind < 8.5) {     // metal / mobiliario
      albedo *= 0.8 + 0.3 * vnoise(gp * 9.0 + height);
      wet = 0.2; gloss = 0.4; gain = 1.3;
    } else if (kind < 9.5) {     // emisor liso (farolas, semáforos, máquinas)
      emissive = vColor * vInfo.z; albedo = vColor * 0.1; gain = 0.0;
    } else if (kind < 10.5) {    // follaje
      float n = vnoise(gp * 2.2 + height * 1.7);
      albedo *= 0.6 + 0.7 * n;
    } else if (kind < 12.5) {    // baldosa podotáctil
      vec2 g = fract(gp / 0.3) - 0.5;
      float dots = smoothstep(0.3, 0.18, length(g));
      albedo = mix(albedo * 0.7, albedo * 1.15, dots);
      wet = 0.25; gloss = 0.4;
    } else {                     // césped
      albedo *= 0.6 + 0.8 * vnoise(gp * 5.0);
    }

    vec3 L = lightAt(game + N.xz * 1.2 * (1.0 - abs(N.y)) * vec2(1.0, -1.0));
    vec3 ambient = vec3(0.016, 0.024, 0.05);
    vec3 c = albedo * (ambient * gain * 0.7 + L * gain * up);

    // Faros y pilotos del coche iluminan lo que tienen delante y detrás.
    vec2 rel = vWorld.xz - uCar;
    if (dot(rel, rel) < 340.0 && gain > 0.0) {
      float forward = dot(rel, uDir);
      float side = abs(rel.x * uDir.y - rel.y * uDir.x);
      float head = smoothstep(1.8, 3.5, forward) * smoothstep(17.0, 5.0, forward) * smoothstep(1.6 + forward * 0.3, 0.3, side) * smoothstep(4.0, 0.6, height);
      c += head * (albedo * vec3(1.3, 1.5, 1.9) * 3.0 + vec3(0.02, 0.026, 0.036));
      float tail = smoothstep(4.5, 1.0, length(rel + uDir * 2.6)) * smoothstep(2.5, 0.3, height);
      c += tail * (0.45 + 0.9 * uBrake) * (albedo * vec3(1.2, 0.1, 0.12) * 3.0 + vec3(0.06, 0.0, 0.007));
    }

    // Reflejo especular del suelo mojado (pasada con el mundo del revés).
    if (wet > 0.0 && N.y > 0.5 && uMirror < 0.5) {
      vec2 uv = gl_FragCoord.xy / uResolution;
      vec2 ripple = vec2(vnoise(gp * 2.3) - 0.5, vnoise(gp * 2.3 + 17.0) - 0.5) * mix(0.012, 0.003, pool);
      float blur = mix(0.016, 0.004, pool);
      vec3 r = texture2D(uReflection, uv + ripple).rgb * 0.36;
      r += texture2D(uReflection, uv + ripple + vec2(0.0, blur)).rgb * 0.22;
      r += texture2D(uReflection, uv + ripple - vec2(0.0, blur)).rgb * 0.22;
      r += texture2D(uReflection, uv + ripple + vec2(0.0, blur * 2.4)).rgb * 0.1;
      r += texture2D(uReflection, uv + ripple - vec2(0.0, blur * 2.4)).rgb * 0.1;
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = 0.04 + 0.96 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
      float strength = clamp((0.06 + 0.3 * wet + 0.5 * pool) * gloss + fres * wet * 0.6, 0.0, 0.9);
      c = c * (1.0 - 0.2 * pool * gloss) + r * strength;
    }
    gl_FragColor = vec4(fogged(c + emissive, vWorld), 1.0);
  }`;

export function cityMaterial(shared: SharedUniforms, u: CityUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...(shared as unknown as Record<string, { value: unknown }>), ...(u as unknown as Record<string, { value: unknown }>) },
    vertexShader: VERTEX, fragmentShader: FRAGMENT,
  });
}

export const blankTexture = (): DataTexture => new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
