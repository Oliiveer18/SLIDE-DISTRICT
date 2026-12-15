/** Versión A: 2D HD completamente cenital. Escenario pre-renderizado y coche de sprites. */
import { LinearFilter, OrthographicCamera, type Texture, TextureLoader } from 'three';
import { Effects } from '../common/effects';
import { type FrameData, loadRaw, View, WetMap } from '../view';
import { Scenery } from './scenery';
import { loadSprites, SpriteCar } from './spriteCar';

export class ViewA extends View {
  private readonly camera = new OrthographicCamera(-20, 20, 10, -10, 1, 200);
  private scenery!: Scenery;
  private effects!: Effects;
  private car!: SpriteCar;

  async load(progress: <T>(p: Promise<T>) => Promise<T>): Promise<void> {
    const asset = './assets/';
    const [base, mask, over, smoke, textures] = await Promise.all([
      progress(loadRaw(`${asset}harbor_base.webp`, 8)),
      progress(loadRaw(`${asset}harbor_mask.webp`)),
      progress(loadRaw(`${asset}harbor_over.webp`)),
      progress(new TextureLoader().loadAsync(`${asset}smoke.webp`)) as Promise<Texture>,
      progress(loadSprites(asset)),
    ]);
    smoke.magFilter = LinearFilter;
    const lamps = this.track.data.lamps;
    const wet = new WetMap(mask.image as HTMLImageElement, this.track.data.bounds);
    this.scenery = new Scenery(this.scene, this.track.data, base, mask, over);
    this.effects = new Effects(this.scene, smoke, lamps, wet, 4.5);
    this.car = new SpriteCar(this.scene, textures, lamps);
    this.camera.rotation.x = -Math.PI / 2;
    this.resize();
    // Precalentado: los efectos se compilan y suben sus texturas al cargar, no al primer derrape.
    this.effects.warm(true);
    this.renderer.initTexture(smoke);
    this.renderer.compile(this.scene, this.camera);
    this.effects.warm(false);
  }

  update({ car, input, contact, dt, time }: FrameData): void {
    const rig = this.rig;
    if (dt > 0) this.effects.update(car, input, contact, dt, rig);
    this.particles = this.effects.particles;
    const c = this.camera;
    c.left = -rig.viewW / 2;
    c.right = rig.viewW / 2;
    c.top = rig.viewH / 2;
    c.bottom = -rig.viewH / 2;
    c.position.set(rig.camX + rig.shakeX, 60, -rig.camY + rig.shakeY);
    c.updateProjectionMatrix();
    this.car.update(car, input, dt);
    this.scenery.update(time, car, rig.camX, rig.camY, rig.viewW, rig.viewH);
  }

  render(): void {
    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera);
  }
}
