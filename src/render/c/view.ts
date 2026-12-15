/** Versión C: la ciudad. Calles, edificios, aceras y rótulos generados desde una semilla, con el mismo coche y los mismos efectos. */
import {
  Color, DirectionalLight, Group, LinearFilter, Mesh, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry,
  ShadowMaterial, type Object3D, type Texture, TextureLoader, Vector2, WebGLRenderTarget,
} from 'three';
import { clamp } from '../../core/math';
import { CAMERAS } from '../common/cameras';
import { bodyVelocity, slipAngle } from '../../core/vehicle';
import { rankLamps } from '../common/carGround';
import { Effects } from '../common/effects';
import { createEnvironment } from '../common/env';
import { createSky } from '../b/sky';
import { type FrameData, View, type WetMap } from '../view';
import { CarView } from '../b/car';
import { createHalos, type SharedUniforms, sharedUniforms } from '../b/harbor3d';
import { buildCity } from './build';
import { bake } from './lightmap';
import { blankTexture, type CityUniforms, cityMaterial } from './shader';
import { createSignAtlas } from './signs';
import { TrafficView } from './trafficView';
import { CityTrack } from '../../core/city';

const TILT = (24 * Math.PI) / 180; // desde la vertical
const FOV = 22;                    // campo vertical: distorsión baja, paralaje suficiente


/** Humedad del suelo para las huellas y el humo: calzada y acera mojadas, el resto seco. */
class CityWet {
  constructor(private readonly city: import('../../core/city').CityData) {}
  at(x: number, y: number): number {
    for (const r of this.city.roads) {
      const d = r.axis === 'y' ? Math.abs(x - r.at) : Math.abs(y - r.at);
      if (d < r.width / 2) return 0.7;
    }
    return 0.2;
  }
}

export class ViewC extends View {
  private readonly perspective = new PerspectiveCamera(FOV, 2, 8, 500);
  private readonly orthographic = new OrthographicCamera(-20, 20, 10, -10, 1, 220);
  private camera: PerspectiveCamera | OrthographicCamera = this.perspective;
  private readonly world = new Group(); // lo que se refleja
  private readonly shared: SharedUniforms = sharedUniforms();
  private readonly reflection = { uReflection: { value: null as Texture | null }, uResolution: { value: new Vector2(1, 1) } };
  private target!: WebGLRenderTarget;
  private readonly blank = blankTexture();
  private effects!: Effects;
  private car!: CarView;
  private sun!: DirectionalLight;
  private shadowFloor!: Mesh;
  private roll = 0;
  private readonly background = new Color();
  private readonly hidden: (Object3D | boolean)[] = [];
  private readonly clear = new Color(0.018, 0.03, 0.055);
  ortho = false;
  /** Índice en CAMERAS. */
  camMode = 0;
  private chaseYaw = 0;
  private chaseStarted = false;
  private sky!: Mesh;
  private trafficView!: TrafficView;

  async load(progress: <T>(p: Promise<T>) => Promise<T>): Promise<void> {
    const asset = './assets/';
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const env = createEnvironment(this.renderer);
    const lamps = this.track.data.lamps;
    const city = (this.track as CityTrack).city;
    const [smoke, car] = await Promise.all([
      progress(new TextureLoader().loadAsync(`${asset}smoke.webp`)) as Promise<Texture>,
      progress(CarView.load(`${asset}kestrel.glb`, this.world, this.scene, env, lamps)),
    ]);
    smoke.magFilter = LinearFilter;
    this.car = car;
    this.target = new WebGLRenderTarget(2, 2, { depthBuffer: true });
    this.reflection.uReflection.value = this.target.texture;
    const atlas = createSignAtlas();
    // La geometría se construye primero porque los rótulos y las máquinas aportan luz al mapa de luz.
    const uniforms = { uLight: { value: atlas }, uLightBox: { value: [0, 0, 1, 1] as [number, number, number, number] }, uAtlas: { value: atlas }, ...this.reflection } as CityUniforms;
    const material = cityMaterial(this.shared, uniforms);
    const built = buildCity(city, material);
    const light = bake(city, built.sources);
    uniforms.uLight.value = light.texture;
    uniforms.uLightBox.value = light.box;
    for (const m of built.meshes) this.world.add(m);
    this.trafficView = new TrafficView(city, built.heads, this.shared, uniforms.uLight, uniforms.uLightBox);
    this.world.add(this.trafficView.group);
    this.scene.add(this.trafficView.overlay);
    this.scene.add(this.world, createHalos(this.track.data, this.shared));
    this.sky = createSky(this.shared);
    this.scene.add(this.sky);
    this.effects = new Effects(this.scene, smoke, lamps, new CityWet(city) as unknown as WetMap, 8);

    this.sun = new DirectionalLight(0xffffff, 0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(512, 512);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -5;
    s.right = s.top = 5;
    s.near = 1;
    s.far = 30;
    this.shadowFloor = new Mesh(new PlaneGeometry(12, 12), new ShadowMaterial({ opacity: 0.5, depthWrite: false }));
    this.shadowFloor.rotation.x = -Math.PI / 2;
    this.shadowFloor.position.y = 0.016;
    this.shadowFloor.receiveShadow = true;
    this.shadowFloor.renderOrder = 3;
    this.scene.add(this.sun, this.sun.target, this.shadowFloor);
    this.camMode = 2;
    this.resize();
    this.effects.warm(true);
    this.renderer.initTexture(smoke);
    this.renderer.compile(this.scene, this.perspective);
    this.effects.warm(false);
  }

  override resize(): void {
    super.resize();
    if (!this.target) return;
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    this.reflection.uResolution.value.copy(size);
    const scale = this.quality === 0 ? 0.5 : 0.34;
    this.target.setSize(Math.max(2, Math.round(size.x * scale)), Math.max(2, Math.round(size.y * scale)));
  }

  update({ car, input, contact, dt, time, traffic }: FrameData): void {
    const rig = this.rig;
    this.trafficView.update(traffic ?? null);
    if (dt > 0) this.effects.update(car, input, contact, dt, rig);
    this.particles = this.effects.particles;
    this.car.update(car, input, dt);

    const u = this.shared;
    u.uTime.value = time;
    u.uCar.value.set(car.x, -car.y);
    u.uDir.value.set(Math.cos(car.heading), -Math.sin(car.heading));
    u.uBrake.value = (input.brake > 0.1 && bodyVelocity(car).u > 0.5) || input.handbrake ? 1 : 0;

    // La cámara se ladea un par de grados con el derrape: se siente sin perder la referencia.
    const lean = Math.hypot(car.vx, car.vy) > 6 ? clamp(slipAngle(car) * 0.035, -0.028, 0.028) : 0;
    this.roll += (lean - this.roll) * (1 - Math.exp(-dt * 3));

    const aspect = rig.viewW / rig.viewH;
    const mode = CAMERAS[this.camMode < 1 ? 2 : this.camMode] ?? CAMERAS[2]; // la cámara aérea no sirve entre rascacielos
    if (!('back' in mode)) {
      this.effects.streakView = null;
      this.sky.visible = false;
      const x = rig.camX + rig.shakeX, z = -rig.camY + rig.shakeY;
      const distance = (rig.viewH * Math.cos(TILT)) / (2 * Math.tan((FOV * Math.PI) / 360));
      if (this.ortho) {
        const c = this.orthographic;
        c.right = rig.viewW / 2;
        c.left = -c.right;
        c.top = (rig.viewH * Math.cos(TILT)) / 2;
        c.bottom = -c.top;
        this.camera = c;
      } else {
        this.perspective.fov = FOV;
        this.perspective.near = 8;
        this.perspective.aspect = aspect;
        this.camera = this.perspective;
      }
      this.camera.position.set(x, distance * Math.cos(TILT), z + distance * Math.sin(TILT));
      this.camera.lookAt(x, 0, z);
      this.camera.rotateZ(this.roll);
      this.camera.updateProjectionMatrix();
    } else {
      this.chaseCamera(mode, car, aspect, dt);
    }

    const { l } = rankLamps(this.track.data.lamps, car.x, car.y)[0]!;
    const dx = l.x - car.x, dy = l.y - car.y, d = Math.hypot(dx, dy) || 1;
    const lean2 = Math.min(1.1, d / l.z); // inclinación de la sombra
    this.sun.position.set(car.x + (dx / d) * lean2 * 10, 10, -(car.y + (dy / d) * lean2 * 10));
    this.sun.target.position.set(car.x, 0, -car.y);
    this.shadowFloor.position.set(car.x, 0.016, -car.y);
  }

  /** Cámara que sigue al coche por detrás: el rumbo mezcla hacia dónde apunta y hacia dónde se mueve, con retardo. */
  private chaseCamera(m: Extract<(typeof CAMERAS)[number], { back: number }>, car: FrameData['car'], aspect: number, dt: number): void {
    const rig = this.rig;
    const speed = Math.hypot(car.vx, car.vy);
    let target = car.heading;
    if (speed > 4) {
      const move = Math.atan2(car.vy, car.vx);
      let d = move - car.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      target = car.heading + d * 0.62 * clamp((speed - 4) / 8, 0, 1);
    }
    if (!this.chaseStarted) { this.chaseYaw = target; this.chaseStarted = true; }
    const diff = Math.atan2(Math.sin(target - this.chaseYaw), Math.cos(target - this.chaseYaw));
    this.chaseYaw += diff * (1 - Math.exp(-dt * 4.4));
    const fx = Math.cos(this.chaseYaw), fy = Math.sin(this.chaseYaw);
    const t = clamp(speed / 34, 0, 1);
    const back = m.back + t * 1.4, up = m.up + t * 0.2;
    const cx = car.x + rig.shakeX, cy = car.y + rig.shakeY;
    this.perspective.near = 0.3;
    this.perspective.fov = m.fov + t * m.widen;
    this.perspective.aspect = aspect;
    this.camera = this.perspective;
    this.camera.position.set(cx - fx * back, up, -(cy - fy * back));
    this.camera.lookAt(car.x + fx * m.ahead, m.lift, -(car.y + fy * m.ahead));
    this.camera.rotateZ(this.roll * 1.6);
    this.camera.updateProjectionMatrix();
    this.sky.visible = true;
    this.sky.position.copy(this.camera.position);
    rig.camX = car.x;
    rig.camY = car.y;
    this.effects.streakView = { camX: car.x, camY: car.y, viewW: 20, viewH: 14 };
  }

  render(): void {
    const r = this.renderer;
    r.info.reset();
    // Pasada 1: el mundo del revés, a media resolución, para el asfalto mojado.
    const background = r.getClearColor(this.background);
    this.shared.uMirror.value = 1;
    this.world.scale.y = -1;
    const visible = this.hidden;
    visible.length = 0;
    for (const o of this.scene.children) {
      // El sol sigue presente: si cambiara el número de luces entre pasadas, se reharían los programas.
      if (o === this.world || o === this.sun || o === this.sky || (o.type === 'Mesh' && (o as Mesh).renderOrder === 9)) continue;
      visible.push(o, o.visible);
      o.visible = false;
    }
    r.shadowMap.autoUpdate = false;
    this.reflection.uReflection.value = this.blank; // no se puede leer la textura en la que se está dibujando
    r.setRenderTarget(this.target);
    r.setClearColor(this.clear, 1);
    r.render(this.scene, this.camera);
    r.setRenderTarget(null);
    this.reflection.uReflection.value = this.target.texture;
    r.setClearColor(background, 1);
    for (let i = 0; i < visible.length; i += 2) (visible[i] as Object3D).visible = visible[i + 1] as boolean;
    this.world.scale.y = 1;
    this.shared.uMirror.value = 0;
    r.shadowMap.autoUpdate = true;
    // Pasada 2: la escena.
    r.render(this.scene, this.camera);
  }
}
