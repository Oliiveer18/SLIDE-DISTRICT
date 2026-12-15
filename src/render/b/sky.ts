/** Cielo nocturno con la silueta de la metrópolis ficticia: se ve al mirar al horizonte con las cámaras de persecución. */
import { BackSide, CanvasTexture, Mesh, NoColorSpace, RepeatWrapping, ShaderMaterial, SphereGeometry } from 'three';
import type { SharedUniforms } from './harbor3d';

export const FOG = [0.058, 0.062, 0.1] as const;

function skyline(): CanvasTexture {
  const W = 2048, H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const palette = ['#ffd9a0', '#ffb347', '#cfe6ff', '#9fe8ff', '#ff6fa5'];
  // Tres planos de edificios: lejos y neblinosos, medios y cercanos oscuros con ventanas.
  const layers = [
    { top: 0.34, vary: 0.2, fill: '#1b1d3a', windows: 0.05, wMin: 18, wMax: 46 },
    { top: 0.26, vary: 0.26, fill: '#121428', windows: 0.14, wMin: 24, wMax: 64 },
    { top: 0.14, vary: 0.2, fill: '#0a0b17', windows: 0.2, wMin: 30, wMax: 80 },
  ];
  for (const layer of layers) {
    let x = -rnd() * 30;
    while (x < W) {
      const w = layer.wMin + rnd() * (layer.wMax - layer.wMin);
      const h = H * (layer.top + rnd() * layer.vary + (rnd() < 0.08 ? 0.25 : 0));
      const y = H - h;
      c.fillStyle = layer.fill;
      c.fillRect(x, y, w, h + 2);
      for (let wy = y + 6; wy < H - 4; wy += 7) {
        for (let wx = x + 4; wx < x + w - 4; wx += 6) {
          if (rnd() > layer.windows) continue;
          c.globalAlpha = 0.35 + rnd() * 0.6;
          c.fillStyle = palette[Math.floor(rnd() * 3.4)]!;
          c.fillRect(wx, wy, 3, 4);
        }
      }
      c.globalAlpha = 1;
      if (layer.windows > 0.1 && rnd() < 0.5) { // rótulo vertical de neón y luz de aviso en la azotea
        c.fillStyle = palette[3 + Math.floor(rnd() * 2)]!;
        c.fillRect(x + w - 6, y + 14, 3, Math.min(h * 0.5, 50));
        c.fillStyle = '#ff2a3a';
        c.fillRect(x + w / 2 - 1.5, y - 7, 3, 3);
      }
      x += w + rnd() * 5;
    }
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = NoColorSpace;
  t.wrapS = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export function createSky(shared: SharedUniforms): Mesh {
  const mesh = new Mesh(new SphereGeometry(100, 48, 24), new ShaderMaterial({
    uniforms: { uSkyline: { value: skyline() }, uMirror: shared.uMirror },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        // z = w: siempre al fondo. Se dibuja el último y solo donde no hay nada delante.
        gl_Position = (projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0)).xyww;
      }`,
    fragmentShader: `
      uniform sampler2D uSkyline; uniform float uMirror;
      varying vec3 vDir;
      const float PI = 3.14159265;
      void main() {
        vec3 d = normalize(vDir);
        if (uMirror > 0.5) d.y = -d.y;
        float elev = asin(clamp(d.y, -1.0, 1.0));
        float az = atan(d.z, d.x) / (2.0 * PI) + 0.5;
        float h = clamp(elev / 1.2, 0.0, 1.0);
        // Degradado: azul casi negro arriba, resplandor violeta y ámbar de ciudad en el horizonte.
        vec3 zenith = vec3(0.012, 0.02, 0.05);
        vec3 haze = vec3(0.085, 0.08, 0.125); // igual que la niebla del suelo: sin costura en el horizonte
        vec3 glow = vec3(0.3, 0.17, 0.1);
        vec3 sky = mix(haze, zenith, pow(h, 0.45));
        sky += glow * smoothstep(0.0, 0.03, elev) * exp(-elev * 11.0) * 0.5;
        // La silueta ocupa unos 12 grados sobre el horizonte.
        float v = (elev + 0.005) / 0.23;
        if (v > 0.0 && v < 1.0) {
          vec4 s = texture2D(uSkyline, vec2(az * 3.0, v));
          sky = mix(sky, s.rgb * 1.15 + haze * 0.18 * (1.0 - v), s.a);
        }
        gl_FragColor = vec4(sky, 1.0);
      }`,
    depthWrite: false, depthTest: true, side: BackSide,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData.keepInMirror = true;
  return mesh;
}
