/** Contrato común de las dos implementaciones visuales y la parte que comparten. */
import { ACESFilmicToneMapping, Scene, Texture, TextureLoader, NoColorSpace, LinearFilter, LinearMipmapLinearFilter, WebGLRenderer } from 'three';
import type { ContactInfo } from '../core/collision';
import { clamp } from '../core/math';
import type { Track } from '../core/track';
import type { CarInput, CarState } from '../core/vehicle';
import type { Rig } from './common/rig';

/** Cámaras de la versión B, en el orden en que se alternan. */
export const CAMERA_NAMES = ['aérea', 'persecución alta', 'persecución baja'] as const;

export const QUALITY = [2, 1.6, 1.3] as const;
export type Version = 'a' | 'b' | 'c';
export const VERSION_NAMES: Record<Version, string> = { a: 'A · 2D HD', b: 'B · 3D', c: 'C · Ciudad' };

export interface FrameData {
  car: CarState;
  input: CarInput;
  contact: ContactInfo;
  /** Segundos de juego avanzados (0 en pausa). */
  dt: number;
  time: number;
  /** Tráfico de la ciudad, si lo hay. */
  traffic?: import('../core/traffic').Traffic | null;
}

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

export abstract class View {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  quality = 0;
  particles = 0;

  constructor(canvas: HTMLCanvasElement, protected readonly track: Track, readonly rig: Rig) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.info.autoReset = false; // hay más de una pasada por fotograma en la versión B
  }

  get pixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, QUALITY[this.quality]!);
  }

  resize(): void {
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  setQuality(level: number): void {
    this.quality = clamp(level, 0, QUALITY.length - 1);
    this.resize();
  }

  /** Estimación de memoria de vídeo: texturas (RGBA con mipmaps) y geometría. */
  memory(): { texturas: number; geometria: number } {
    let textures = 0, geometry = 0;
    const seen = new Set<unknown>();
    const count = (value: unknown) => {
      if (!(value instanceof Texture) || seen.has(value)) return;
      seen.add(value);
      const image = value.image as { width?: number; height?: number } | undefined;
      if (image?.width && image.height) textures += image.width * image.height * 4 * (value.generateMipmaps ? 1.33 : 1);
    };
    this.scene.traverse((o) => {
      const mesh = o as unknown as {
        geometry?: { attributes: Record<string, { array: ArrayLike<number> & { byteLength?: number } }>; index?: { array: { byteLength: number } } | null };
        material?: Record<string, unknown> & { uniforms?: Record<string, { value: unknown }> };
      };
      if (mesh.geometry && !seen.has(mesh.geometry)) {
        seen.add(mesh.geometry);
        for (const a of Object.values(mesh.geometry.attributes)) geometry += a.array.byteLength ?? 0;
        geometry += mesh.geometry.index?.array.byteLength ?? 0;
      }
      if (!mesh.material) return;
      for (const v of Object.values(mesh.material)) count(v);
      for (const u of Object.values(mesh.material.uniforms ?? {})) count(u.value);
    });
    return { texturas: Math.round(textures / 1048576), geometria: +(geometry / 1048576).toFixed(1) };
  }

  abstract load(progress: <T>(p: Promise<T>) => Promise<T>): Promise<void>;
  abstract update(frame: FrameData): void;
  abstract render(): void;
}
