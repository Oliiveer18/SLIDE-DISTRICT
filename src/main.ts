import './ui/style.css';
import { Texture, TextureLoader } from 'three';
import { Autopilot } from './core/autopilot';
import { FIXED_DT, FixedStepper } from './core/loop';
import { Track, type TrackData } from './core/track';
import { type CarInput, type CarParams, NEUTRAL, slipAngle, speedOf } from './core/vehicle';
import { World } from './core/world';
import kestrel from './data/cars/kestrel.json';
import harbor from './data/tracks/harbor.json';
import { DriveStats, FrameStats, Heartbeat } from './game/telemetry';
import { Input, type Scheme, SCHEMES } from './input/input';
import { CarView } from './render/car';
import { Effects } from './render/effects';
import { createEnvironment } from './render/env';
import { loadRaw, Scenery, WetMap } from './render/scenery';
import { QUALITY, Stage } from './render/stage';
import { Hud } from './ui/hud';

declare const __VERSION__: string;

const TEST_SECONDS = 600;
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

interface Settings { scheme: Scheme; shake: boolean; quality: 'auto' | 0 | 1 | 2; perf: boolean }
const DEFAULTS: Settings = { scheme: 'deslizar', shake: true, quality: 'auto', perf: false };

function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('slide-district:ajustes') ?? '{}') }; } catch { return { ...DEFAULTS }; }
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const settings = loadSettings();
  const save = () => { try { localStorage.setItem('slide-district:ajustes', JSON.stringify(settings)); } catch { /* sin almacenamiento */ } };
  const heartbeat = new Heartbeat();
  const started = performance.now();

  const canvas = $<HTMLCanvasElement>('game');
  const stage = new Stage(canvas);
  const track = new Track(harbor as TrackData);
  const world = new World(track, kestrel as CarParams);

  let done = 0;
  const progress = <T>(p: Promise<T>): Promise<T> => p.then((v) => { done++; $('progress').style.width = `${(done / 6) * 100}%`; return v; });
  const asset = (name: string) => `./assets/${name}`;
  const env = createEnvironment(stage.renderer);
  const [base, mask, over, smoke, car] = await Promise.all([
    progress(loadRaw(asset('harbor_base.webp'), 8)),
    progress(loadRaw(asset('harbor_mask.webp'))),
    progress(loadRaw(asset('harbor_over.webp'))),
    progress(new TextureLoader().loadAsync(asset('smoke.webp'))),
    progress(CarView.load(asset('kestrel.glb'), stage.scene, env, track.data.lamps)),
  ]);
  const wet = new WetMap(mask.image as HTMLImageElement, track.data.bounds);
  const scenery = new Scenery(stage.scene, track.data, base, mask, over);
  const effects = new Effects(stage.scene, smoke, track.data.lamps, wet);
  await progress(Promise.resolve(document.fonts?.ready));
  const loadSeconds = (performance.now() - started) / 1000;

  const hud = new Hud();
  const stepper = new FixedStepper();
  const pilot = new Autopilot();
  let frames = new FrameStats();
  let testFrames = new FrameStats();
  let interruptions = 0;
  let drive = new DriveStats();
  let minutes: FrameStats[] = [];
  let recent = new FrameStats();
  let state: 'title' | 'play' | 'pause' = 'title';
  let testing = false;
  let testTime = 0;
  let testResult: Record<string, unknown> | null = null;
  let wakeLock: { release(): Promise<void> } | null = null;
  let previous = 0;
  let time = 0;
  let slowWindows = 0;
  let qualityDrops = 0;
  let input: CarInput = NEUTRAL;

  const controls = new Input($('touch'), {
    pause: () => (state === 'play' ? pause() : state === 'pause' ? resume() : undefined),
    reset: () => { world.recover(); drive.resets++; },
  });

  const applySettings = () => {
    controls.scheme = settings.scheme;
    $('touch').dataset.scheme = settings.scheme;
    stage.shakeEnabled = settings.shake;
    stage.setQuality(settings.quality === 'auto' ? 0 : settings.quality);
    $('perf').hidden = !settings.perf;
    $('toggleShake').textContent = `Vibración de cámara: ${settings.shake ? 'sí' : 'no'}`;
    $('toggleQuality').textContent = `Resolución: ${settings.quality === 'auto' ? 'automática' : `×${QUALITY[settings.quality]}`}`;
    $('togglePerf').textContent = `Medidor: ${settings.perf ? 'visible' : 'oculto'}`;
    for (const b of $('schemes').children) b.classList.toggle('selected', (b as HTMLElement).dataset.scheme === settings.scheme);
    save();
  };
  for (const [key, label] of Object.entries(SCHEMES)) {
    const b = document.createElement('button');
    b.textContent = label;
    b.dataset.scheme = key;
    b.onclick = () => { settings.scheme = key as Scheme; applySettings(); };
    $('schemes').append(b);
  }

  const show = () => {
    $('title').hidden = state !== 'title';
    $('menu').hidden = state !== 'pause';
    $('hud').hidden = state === 'title';
    $('touch').hidden = state !== 'play' || testing;
    $('touch').classList.remove('ghost');
  };
  const lock = async () => {
    try { wakeLock = await (navigator as unknown as { wakeLock: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock.request('screen'); } catch { wakeLock = null; }
  };
  function play(): void { state = 'play'; controls.clear(); previous = 0; show(); void lock(); }
  function pause(): void {
    state = 'pause';
    controls.clear();
    $('padName').textContent = controls.gamepadName ? `Mando detectado: ${controls.gamepadName}` : 'No se detecta mando (pulsa un botón con él conectado).';
    show();
  }
  function resume(): void { $('report').hidden = true; play(); }
  function startTest(): void {
    testing = true;
    testTime = 0;
    testResult = null;
    testFrames = new FrameStats();
    minutes = [];
    interruptions = 0;
    heartbeat.reset();
    world.recover();
    play();
  }
  function endTest(completed: boolean): void {
    testing = false;
    $('test').hidden = true;
    testResult = {
      completada: completed, segundos: Math.round(testTime), recargasDetectadas: heartbeat.reloads,
      interrupciones: interruptions, global: testFrames.summary(), porMinuto: minutes.map((m) => ({ fps: +m.fps.toFixed(1), p95: m.percentile(0.95), tirones: m.hitches })),
    };
    void wakeLock?.release().catch(() => undefined);
  }

  // Estimación de la memoria de vídeo ocupada por las texturas (RGBA sin comprimir, con mipmaps).
  const textureMegabytes = (): number => {
    let bytes = 0;
    const seen = new Set<unknown>();
    const count = (value: unknown) => {
      if (!(value instanceof Texture) || seen.has(value)) return;
      seen.add(value);
      const image = value.image as { width?: number; height?: number } | undefined;
      if (image?.width && image.height) bytes += image.width * image.height * 4 * (value.generateMipmaps ? 1.33 : 1);
    };
    stage.scene.traverse((o) => {
      const material = (o as unknown as { material?: Record<string, unknown> & { uniforms?: Record<string, { value: unknown }> } }).material;
      if (!material) return;
      for (const v of Object.values(material)) count(v);
      for (const u of Object.values(material.uniforms ?? {})) count(u.value);
    });
    return Math.round(bytes / 1048576);
  };

  const report = (): string => {
    const info = stage.renderer.info;
    const gl = stage.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return JSON.stringify({
      juego: 'SLIDE DISTRICT · Fase 1', version: __VERSION__, fecha: new Date().toISOString(),
      dispositivo: {
        navegador: navigator.userAgent, pantalla: [screen.width, screen.height, window.devicePixelRatio],
        ventana: [window.innerWidth, window.innerHeight], lienzo: [canvas.width, canvas.height],
        gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null, instalado: matchMedia('(display-mode: standalone)').matches,
      },
      render: { memoriaTexturasMB: textureMegabytes(), escalaResolucion: stage.pixelRatio, bajadasDeCalidad: qualityDrops, llamadas: info.render.calls, triangulos: info.render.triangles, texturas: info.memory.textures, cargaS: +loadSeconds.toFixed(1) },
      rendimiento: frames.summary(),
      prueba10min: testResult,
      recargasDetectadas: heartbeat.reloads,
      conduccion: { esquema: settings.scheme, entrada: controls.source, mando: controls.gamepadName || null, toques: controls.touches, ...drive.summary(), puntos: world.scorer.banked },
    }, null, 1);
  };

  $('play').onclick = () => play();
  $('stress').onclick = () => startTest();
  $('stress2').onclick = () => startTest();
  $('pauseButton').onclick = () => pause();
  $('resume').onclick = () => resume();
  $('recover').onclick = () => { world.recover(); drive.resets++; resume(); };
  $('restart').onclick = () => { world.scorer.banked = 0; world.recover(); drive = new DriveStats(); frames = new FrameStats(); resume(); };
  $('toggleShake').onclick = () => { settings.shake = !settings.shake; applySettings(); };
  $('toggleQuality').onclick = () => {
    settings.quality = settings.quality === 'auto' ? 0 : settings.quality === 2 ? 'auto' : ((settings.quality + 1) as 1 | 2);
    applySettings();
  };
  $('togglePerf').onclick = () => { settings.perf = !settings.perf; applySettings(); };
  $('showReport').onclick = () => { $<HTMLTextAreaElement>('reportText').value = report(); $('report').hidden = false; };
  $('closeReport').onclick = () => { $('report').hidden = true; };
  $('copyReport').onclick = async () => {
    const area = $<HTMLTextAreaElement>('reportText');
    try { await navigator.clipboard.writeText(area.value); $('copyReport').textContent = 'Copiado ✓'; } catch { area.select(); document.execCommand('copy'); }
  };
  $('shareReport').onclick = () => void navigator.share?.({ title: 'Informe SLIDE DISTRICT', text: $<HTMLTextAreaElement>('reportText').value }).catch(() => undefined);

  window.addEventListener('resize', () => stage.resize());
  document.addEventListener('visibilitychange', () => {
    previous = 0;
    if (document.hidden && testing) interruptions++;
    if (document.hidden && state === 'play' && !testing) pause();
    else if (!document.hidden && testing) void lock();
  });
  for (const type of ['gesturestart', 'dblclick', 'contextmenu']) document.addEventListener(type, (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => { if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault(); }, { passive: false });

  applySettings();
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  $('install').hidden = standalone || !/iPhone|iPad/.test(navigator.userAgent);
  $('loading').hidden = true;
  $('menuStart').hidden = false;
  show();

  const tick = (dt: number, draw = true): void => {
    time += dt;
    let contact = world.contact;
    if (state !== 'pause') {
      const driving = state === 'play';
      const auto = testing || !driving;
      const manual = driving ? controls.read(dt) : NEUTRAL;
      const { steps } = stepper.advance(dt);
      let impact = 0;
      for (let i = 0; i < steps; i++) {
        input = auto ? pilot.input(world.car, track, FIXED_DT) : manual;
        const c = world.step(input, FIXED_DT);
        if (c.impact > impact) { impact = c.impact; contact = { ...c }; } else if (impact === 0) contact = c;
        if (driving && !testing) drive.update(world.car, c.impact, world.scorer.multiplier, FIXED_DT);
      }
      if (impact > 2) {
        stage.kick(Math.min(0.6, impact * 0.05));
        if (driving) navigator.vibrate?.(30);
      }
      if (steps > 0) effects.update(world.car, input, contact, steps * FIXED_DT);
    }
    const car = world.car;
    stage.follow(car.x, car.y, car.vx, car.vy, track.data.bounds, dt);
    carView.update(car, input, state === 'pause' ? 0 : dt);
    scenery.update(time, car, stage.camX, stage.camY, stage.viewW, stage.viewH);
    if (draw) stage.render();
    hud.update(world.scorer, speedOf(car), slipAngle(car), dt);
  };
  const carView = car;

  let perfClock = 0;
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    const ms = previous ? now - previous : 0;
    previous = now;
    const dt = Math.min(0.1, ms / 1000);
    if (ms > 0 && ms < 2000 && state === 'play') {
      frames.add(ms);
      recent.add(ms);
      if (testing) {
        testFrames.add(ms);
        const m = Math.floor(testTime / 60);
        (minutes[m] ??= new FrameStats()).add(ms);
        testTime += ms / 1000;
        const left = Math.max(0, TEST_SECONDS - testTime);
        $('test').hidden = false;
        $('test').textContent = `PRUEBA AUTOMÁTICA  ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
        if (testTime >= TEST_SECONDS) {
          endTest(true);
          pause();
          $('showReport').click();
        }
      }
      // Resolución adaptable: dos ventanas seguidas lentas bajan un escalón.
      if (recent.total > 3000) {
        slowWindows = recent.percentile(0.9) > 22 ? slowWindows + 1 : 0;
        if (settings.quality === 'auto' && slowWindows >= 2 && stage.quality < QUALITY.length - 1) {
          stage.setQuality(stage.quality + 1);
          qualityDrops++;
          slowWindows = 0;
        }
        recent = new FrameStats();
      }
    }
    heartbeat.tick(dt);
    tick(dt);
    perfClock += dt;
    if (settings.perf && perfClock > 0.5) {
      perfClock = 0;
      const i = stage.renderer.info;
      $('perf').textContent = `${frames.fps.toFixed(0)} FPS · p95 ${frames.percentile(0.95)} ms · tirones ${frames.hitches}\n` +
        `×${stage.pixelRatio} ${canvas.width}×${canvas.height} · ${i.render.calls} llamadas · ${(i.render.triangles / 1000).toFixed(0)}k tri · ${effects.particles} part.`;
    }
    // Los botones de la prueba se apagan al pulsar pausa.
    if (testing && state === 'pause') { endTest(false); show(); }
    for (const b of $('touch').querySelectorAll<HTMLElement>('[data-role]')) b.classList.toggle('held', controls.isHeld(b.dataset.role!));
    const knob = controls.knob();
    $('knob').hidden = !knob;
    if (knob) {
      $('knob').style.left = `${Math.max(90, knob.origin)}px`;
      ($('knob').firstElementChild as HTMLElement).style.transform = `translateX(${Math.max(-60, Math.min(60, knob.x - knob.origin))}px)`;
    }
    // Con mando o teclado los botones se ocultan, pero la capa sigue atenta: un toque los recupera.
    $('touch').classList.toggle('ghost', controls.source !== 'tactil' || !matchMedia('(pointer: coarse)').matches);
  };

  // Gancho para las capturas automáticas: ?captura detiene el bucle y permite avanzar el reloj a mano.
  if (params.has('captura')) {
    (window as unknown as { sd: unknown }).sd = {
      world, stage, effects, tick, play, startTest,
      // Avanza la simulación y los efectos; solo dibuja el último fotograma.
      advance: (seconds: number) => {
        const n = Math.round(seconds * 60);
        for (let i = 0; i < n; i++) tick(1 / 60, i === n - 1);
      },
    };
    return;
  }
  requestAnimationFrame(frame);
}

main().catch((error: unknown) => {
  $('loading').hidden = false;
  $('loadingText').textContent = `No se pudo arrancar: ${error instanceof Error ? error.message : String(error)}`;
});
