/** Coche de la versión A: capas 2D renderizadas del modelo, iluminadas en directo con su mapa de normales. */
import {
  Group, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, PlaneGeometry, type Scene, ShaderMaterial, SRGBColorSpace,
  type Texture, TextureLoader, Vector2, Vector3,
} from 'three';
import { clamp } from '../../core/math';
import type { Lamp } from '../../core/track';
import { bodyVelocity, type CarInput, type CarState } from '../../core/vehicle';
import sprites from '../../data/cars/kestrel_sprites.json';
import { CarGround, rankLamps } from '../common/carGround';
import { createPanorama } from '../common/env';

type Layer = keyof typeof sprites.layers;

export async function loadSprites(base: string): Promise<Texture[]> {
  return Promise.all(['albedo', 'normal', 'mask', 'light'].map(async (name) => {
    const t = await new TextureLoader().loadAsync(`${base}car2d_${name}.webp`);
    t.colorSpace = name === 'albedo' ? SRGBColorSpace : NoColorSpace;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 4;
    return t;
  }));
}

const VERTEX = `
  uniform vec4 uRegion;
  varying vec2 vUv; varying vec2 vWorld;
  void main() {
    vUv = uRegion.xy + uv * uRegion.zw;
    vec4 p = modelMatrix * vec4(position, 1.0);
    vWorld = vec2(p.x, -p.z);
    gl_Position = projectionMatrix * viewMatrix * p;
  }`;

const FRAGMENT = `
  uniform sampler2D uAlbedo, uNormal, uMask, uLight, uPanorama;
  uniform vec2 uHeading;            // (cos, sin) de la capa
  uniform vec3 uLampPos[3];         // (x, y, altura) en el mundo
  uniform vec3 uLampColor[3];
  uniform float uBrake;
  varying vec2 vUv; varying vec2 vWorld;
  const float PI = 3.14159265;

  vec3 panorama(vec3 r) {
    vec2 uv = vec2(atan(r.y, r.x) / (2.0 * PI) + 0.5, asin(clamp(r.z, -1.0, 1.0)) / PI + 0.5);
    vec3 c = textureLod(uPanorama, uv, 0.0).rgb;
    return pow(c, vec3(2.2));
  }

  void main() {
    vec4 albedo = texture2D(uAlbedo, vUv);
    if (albedo.a < 0.02) discard;
    vec3 n = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
    n.xy = vec2(n.x * uHeading.x - n.y * uHeading.y, n.x * uHeading.y + n.y * uHeading.x);
    n = normalize(n);
    vec3 mask = texture2D(uMask, vUv).rgb;
    vec3 lamps = texture2D(uLight, vUv).rgb;
    float paint = mask.r, glass = mask.g, metal = mask.b;

    vec3 view = vec3(0.0, 0.0, 1.0);
    vec3 r = reflect(-view, n);
    vec3 pos = vec3(vWorld, 0.9);
    vec3 diffuse = vec3(0.26, 0.30, 0.42) * (0.55 + 0.45 * n.z);
    diffuse += vec3(0.26, 0.34, 0.52) * max(dot(n, normalize(vec3(-0.5, 0.45, 0.74))), 0.0);
    vec3 spec = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      vec3 d = uLampPos[i] - pos;
      float dist = length(d);
      vec3 l = d / dist;
      float att = 1.0 / (1.0 + dist * dist * 0.018);
      diffuse += uLampColor[i] * max(dot(n, l), 0.0) * att * 1.25;
      spec += uLampColor[i] * att * (pow(max(dot(r, l), 0.0), 60.0) * 2.4 + pow(max(dot(r, l), 0.0), 8.0) * 0.12);
    }
    float fresnel = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
    vec3 env = panorama(r);
    float reflectivity = paint * (0.09 + 0.6 * fresnel) + glass * (0.45 + 0.5 * fresnel) + metal * 0.7;

    vec3 color = albedo.rgb * diffuse * (1.0 - metal * 0.4) + env * reflectivity + spec * (paint + glass + metal * 0.6);
    color += lamps.r * vec3(1.0, 0.02, 0.05) * (0.9 + 2.6 * uBrake);
    color += lamps.g * vec3(1.6, 1.75, 2.1) + lamps.b * vec3(0.45, 1.3, 1.5);

    gl_FragColor = vec4(color, albedo.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class SpriteCar {
  private readonly root = new Group();
  private readonly body = new Group();
  private readonly wheels: Group[] = [];
  private readonly ground: CarGround;
  private readonly materials: { material: ShaderMaterial; steer: boolean }[] = [];
  private readonly lampPos = [new Vector3(), new Vector3(), new Vector3()];
  private readonly lampColor = [new Vector3(), new Vector3(), new Vector3()];
  private readonly brake = { value: 0 };
  private roll = 0;
  private pitch = 0;

  constructor(scene: Scene, textures: Texture[], private readonly lamps: Lamp[]) {
    const [albedo, normal, mask, light] = textures;
    const panorama = createPanorama();
    const [aw, ah] = sprites.atlas as [number, number];
    const make = (name: Layer, order: number, steer: boolean): Mesh => {
      const layer = sprites.layers[name];
      const [w, h] = layer.meters as [number, number];
      const material = new ShaderMaterial({
        uniforms: {
          uAlbedo: { value: albedo }, uNormal: { value: normal }, uMask: { value: mask }, uLight: { value: light },
          uPanorama: { value: panorama },
          uRegion: { value: [layer.x / aw, 1 - (layer.y + layer.h) / ah, layer.w / aw, layer.h / ah] },
          uHeading: { value: new Vector2(1, 0) }, uLampPos: { value: this.lampPos }, uLampColor: { value: this.lampColor },
          uBrake: this.brake,
        },
        vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, depthTest: false,
      });
      this.materials.push({ material, steer });
      const mesh = new Mesh(new PlaneGeometry(w, h), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = order;
      return mesh;
    };
    for (const [axle, layer] of [['front', 'wheelF'], ['rear', 'wheelR']] as const) {
      const [x, y] = sprites.wheels[axle] as [number, number];
      for (const side of [1, -1]) {
        const wheel = new Group();
        wheel.position.set(x, 0.3, -y * side);
        wheel.add(make(layer, 5, axle === 'front'));
        this.wheels.push(wheel);
        this.root.add(wheel);
      }
    }
    const shell = make('body', 6, false);
    this.body.add(shell);
    this.body.position.y = 0.8;
    this.root.add(this.body);
    this.ground = new CarGround(scene);
    scene.add(this.root);
  }

  update(car: CarState, input: CarInput, dt: number): void {
    const { u } = bodyVelocity(car);
    this.root.position.set(car.x, 0, -car.y);
    this.root.rotation.y = car.heading;
    // Balanceo y cabeceo: la carrocería se desplaza unos centímetros sobre las ruedas.
    const k = 1 - Math.exp(-dt * 8);
    this.roll += (clamp(car.yawRate * u * 0.0042, -0.075, 0.075) - this.roll) * k;
    this.pitch += (clamp(car.accelLong * 0.0035, -0.04, 0.04) - this.pitch) * k;
    this.body.position.x = -this.pitch * 1.6;
    this.body.position.z = this.roll * 1.3;
    this.wheels[0]!.rotation.y = car.steer;
    this.wheels[1]!.rotation.y = car.steer;

    this.brake.value = (input.brake > 0.1 && u > 0.5) || input.handbrake ? 1 : 0;
    for (const { material, steer } of this.materials) {
      const a = car.heading + (steer ? car.steer : 0);
      (material.uniforms.uHeading!.value as Vector2).set(Math.cos(a), Math.sin(a));
    }
    const ranked = rankLamps(this.lamps, car.x, car.y);
    for (let i = 0; i < 3; i++) {
      const { l, w } = ranked[i]!;
      const fade = clamp((w - ranked[3]!.w) / (w + 1e-9) * 2.5, 0, 1) * l.power;
      this.lampPos[i]!.set(l.x, l.y, l.z * 0.75);
      const hex = parseInt(l.color.slice(1), 16);
      const lin = (v: number) => (v / 255) ** 2.2;
      this.lampColor[i]!.set(lin(hex >> 16), lin((hex >> 8) & 255), lin(hex & 255)).multiplyScalar(2.2 * fade);
    }
    this.ground.update(car, input, ranked);
  }
}
