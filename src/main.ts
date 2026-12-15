import './ui/style.css';
import { Autopilot } from './core/autopilot';
import { FIXED_DT, FixedStepper } from './core/loop';
import { CityTrack, generateCity } from './core/city';
import { Traffic } from './core/traffic';
import { Track, type TrackData } from './core/track';
import { type CarInput, type CarParams, NEUTRAL, slipAngle, speedOf } from './core/vehicle';
import { World } from './core/world';
import kestrel from './data/cars/kestrel.json';
import harbor from './data/tracks/harbor.json';
import { DriveStats, FrameStats, Heartbeat } from './game/telemetry';
import { Input, type Scheme, SCHEMES } from './input/input';
import { Rig } from './render/common/rig';
import { CAMERA_NAMES, QUALITY, type Version, type View, VERSION_NAMES } from './render/view';
import { Garage } from './ui/garage';
import { Hud } from './ui/hud';

declare const __VERSION__: string;
const BUILD_STAMP = __VERSION__;

const TEST_SECONDS = 600;
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
$('build').textContent = `compilación ${BUILD_STAMP}`;

interface Settings { scheme: Scheme; shake: boolean; quality: 'auto' | 0 | 1 | 2; perf: boolean; version: Version; ortho: boolean; camera: number }
const DEFAULTS: Settings = { scheme: 'deslizar', shake: true, quality: 'auto', perf: false, version: 'a', ortho: false, camera: 2 };
const REPORTS = 'slide-district:informes';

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
  const asked = params.get('v');
  if (asked === 'a' || asked === 'b' || asked === 'c') settings.version = asked;
  const version = settings.version;
  const track: Track = version === 'c' ? new CityTrack(generateCity()) : new Track(harbor as TrackData);
  const rig = new Rig();
  // Cada versión se descarga solo si se elige: así la carga y la memoria de una no pesan en la otra.
  const view: View = version === 'c'
    ? new (await import('./render/c/view')).ViewC(canvas, track, rig)
    : version === 'b'
      ? new (await import('./render/b/view')).ViewB(canvas, track, rig)
      : new (await import('./render/a/view')).ViewA(canvas, track, rig);
  const garage = new Garage($('garage'), kestrel as CarParams, () => { world.params = garage.params(); refreshGarage(); });
  const world = new World(track, garage.params());
  if (track instanceof CityTrack) world.traffic = new Traffic(track.city);
  const refreshGarage = () => { for (const e of document.querySelectorAll('.gc')) e.textContent = `${garage.save.credits.toLocaleString('es-ES')} pts`; };
  refreshGarage();

  let done = 0;
  const progress = <T>(p: Promise<T>): Promise<T> => p.then((v) => { done++; $('progress').style.width = `${(done / 6) * 100}%`; return v; });
  await view.load(progress);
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
  let cpu = new FrameStats(); // coste en CPU de simular y preparar cada fotograma

  const controls = new Input($('touch'), {
    pause: () => (state === 'play' ? pause() : state === 'pause' ? resume() : undefined),
    reset: () => { world.recover(); drive.resets++; },
    padConnected: (name) => toast(`Mando conectado · ${name.replace(/\s*\(.*$/, '').slice(0, 40)}`),
  });
  let lastBanked = 0;
  let toastTimer = 0;
  function toast(text: string): void {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove('on'), 2200);
  }

  const applySettings = () => {
    controls.scheme = settings.scheme;
    $('touch').dataset.scheme = settings.scheme;
    rig.shakeEnabled = settings.shake;
    if ('camMode' in view) (view as View & { camMode: number }).camMode = settings.camera;
    view.setQuality(settings.quality === 'auto' ? 0 : settings.quality);
    $('perf').hidden = !settings.perf;
    $('toggleShake').textContent = `Vibración de cámara: ${settings.shake ? 'sí' : 'no'}`;
    $('toggleQuality').textContent = `Resolución: ${settings.quality === 'auto' ? 'automática' : `×${QUALITY[settings.quality]}`}`;
    $('togglePerf').textContent = `Medidor: ${settings.perf ? 'visible' : 'oculto'}`;
    $('toggleCamera').hidden = version === 'a';
    for (const id of ['stress', 'stress2']) $(id).hidden = version === 'c';
    $('toggleCamera').textContent = `Cámara: ${CAMERA_NAMES[version === 'c' && settings.camera < 1 ? 2 : settings.camera] ?? 'aérea'}`;
    for (const b of document.querySelectorAll<HTMLElement>('[data-version]')) b.classList.toggle('selected', b.dataset.version === version);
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

  // Cambiar de versión recarga la página: la otra arranca con la memoria limpia.
  const switchTo = (v: Version) => {
    if (v === version) return;
    settings.version = v;
    save();
    const url = new URL(location.href);
    url.searchParams.set('v', v);
    location.replace(url);
  };
  for (const b of document.querySelectorAll<HTMLElement>('[data-version]')) b.onclick = () => switchTo(b.dataset.version as Version);
  $('versionName').textContent = VERSION_NAMES[version];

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
  function play(): void { world.params = garage.params(); state = 'play'; controls.clear(); previous = 0; show(); void lock(); }
  function pause(): void {
    state = 'pause';
    controls.clear();
    $('padName').textContent = controls.gamepadName ? `Mando detectado: ${controls.gamepadName}` : 'No se detecta mando (pulsa un botón con él conectado).';
    show();
  }
  function resume(): void { $('report').hidden = true; play(); }
  function startTest(): void {
    world.params = kestrel as CarParams; // la prueba de rendimiento siempre con el coche de serie
    testing = true;
    testTime = 0;
    testResult = null;
    testFrames = new FrameStats();
    cpu = new FrameStats();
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
      interrupciones: interruptions, global: testFrames.summary(), costeCpuMs: { p50: cpu.percentile(0.5), p95: cpu.percentile(0.95) }, porMinuto: minutes.map((m) => ({ fps: +m.fps.toFixed(1), p95: m.percentile(0.95), tirones: m.hitches })),
    };
    void wakeLock?.release().catch(() => undefined);
  }

  const storedReports = (): Record<string, unknown> => {
    try { return JSON.parse(localStorage.getItem(REPORTS) ?? '{}'); } catch { return {}; }
  };

  // Bytes descargados por esta versión (si el navegador los tenía en caché, cuenta su tamaño).
  const downloadedMegabytes = (): number => {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const bytes = entries.reduce((sum, e) => sum + (e.transferSize || e.encodedBodySize || 0), 0);
    return +(bytes / 1048576).toFixed(1);
  };

  const measure = () => {
    const info = view.renderer.info;
    const gl = view.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const memory = view.memory();
    return {
      version: __VERSION__, fecha: new Date().toISOString(),
      dispositivo: {
        navegador: navigator.userAgent, pantalla: [screen.width, screen.height, window.devicePixelRatio],
        ventana: [window.innerWidth, window.innerHeight], lienzo: [canvas.width, canvas.height],
        gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null, instalado: matchMedia('(display-mode: standalone)').matches,
      },
      render: {
        memoriaTexturasMB: memory.texturas, memoriaGeometriaMB: memory.geometria, escalaResolucion: view.pixelRatio,
        bajadasDeCalidad: qualityDrops, llamadas: info.render.calls, triangulos: info.render.triangles,
        cargaS: +loadSeconds.toFixed(1), descargaMB: downloadedMegabytes(), camara: version !== 'a' ? (CAMERA_NAMES[settings.camera] ?? 'aérea') : 'cenital',
      },
      rendimiento: { ...frames.summary(), costeCpuMs: { p50: cpu.percentile(0.5), p95: cpu.percentile(0.95) } },
      prueba10min: testResult,
      recargasDetectadas: heartbeat.reloads,
      conduccion: { esquema: settings.scheme, entrada: controls.source, mando: controls.gamepadName || null, toques: controls.touches, ...drive.summary(), puntos: world.scorer.banked },
    };
  };

  const report = (): string => {
    const all = storedReports();
    const current = measure();
    // Solo se guarda si hay algo jugado, para no pisar una medición buena con una vacía.
    if (frames.frames > 300 || testResult) {
      all[version] = current;
      try { localStorage.setItem(REPORTS, JSON.stringify(all)); } catch { /* sin almacenamiento */ }
    }
    const other = version === 'a' ? 'b' : version === 'b' ? 'a' : 'b';
    return JSON.stringify({
      juego: 'SLIDE DISTRICT · Fase 1 · comparación A/B',
      [VERSION_NAMES[version]]: current,
      [VERSION_NAMES[other]]: all[other] ?? 'sin medir todavía: juega esa versión y abre su informe',
    }, null, 1);
  };

  $('play').onclick = () => play();
  $('garageTitle').onclick = () => garage.open();
  $('garagePause').onclick = () => garage.open();
  $('stress').onclick = () => startTest();
  $('stress2').onclick = () => startTest();
  $('pauseButton').onclick = () => pause();
  $('resume').onclick = () => resume();
  $('recover').onclick = () => { world.recover(); drive.resets++; resume(); };
  $('restart').onclick = () => { world.scorer.banked = 0; world.recover(); drive = new DriveStats(); frames = new FrameStats(); cpu = new FrameStats(); resume(); };
  $('toggleCamera').onclick = () => { settings.camera = version === 'c' ? (settings.camera === 2 ? 1 : 2) : (settings.camera + 1) % CAMERA_NAMES.length; applySettings(); };
  const nextVersion: Version = version === 'a' ? 'b' : version === 'b' ? 'c' : 'a';
  $('switchVersion').onclick = () => { report(); switchTo(nextVersion); };
  $('switchVersion').textContent = `Cambiar a ${VERSION_NAMES[nextVersion]}`;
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

  window.addEventListener('resize', () => {
    view.resize();
    // En vertical no se ve la pista: se pausa (la prueba automática sigue).
    if (window.innerHeight > window.innerWidth && state === 'play' && !testing) pause();
  });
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
    let simulated = 0;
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
        rig.kick(Math.min(0.6, impact * 0.05));
        if (driving) {
          navigator.vibrate?.(30);
          controls.rumble(Math.min(1, 0.3 + impact * 0.04), Math.min(1, 0.4 + impact * 0.06), 140); // golpe: grave y seco
        }
      }
      simulated = steps * FIXED_DT;
      if (driving && !testing) {
        // El derrape se nota en las manos: vibración fina que crece con el ángulo y grave con la velocidad.
        const slip = Math.abs(slipAngle(world.car)), speed = speedOf(world.car);
        if (slip > 0.17 && speed > 6) controls.rumble(0.12 + Math.min(0.35, slip * 0.4), 0.05 + Math.min(0.25, speed * 0.006), 90);
        if (world.scorer.banked > lastBanked) { controls.rumble(0.7, 0.3, 110); navigator.vibrate?.(12); garage.earn(world.scorer.banked - lastBanked); refreshGarage(); } // puntos cobrados
        lastBanked = world.scorer.banked;
        if (world.events.length) { toast(world.events[world.events.length - 1]!); world.events.length = 0; controls.rumble(0.35, 0.15, 70); }
      } else world.events.length = 0;
    }
    const car = world.car;
    rig.follow(car.x, car.y, car.vx, car.vy, track.data.bounds, dt, window.innerWidth / Math.max(1, window.innerHeight));
    view.update({ car, input, contact, dt: simulated, time, traffic: world.traffic });
    if (draw) view.render();
    hud.update(world.scorer, speedOf(car), slipAngle(car), dt);
  };

  let perfClock = 0;
  // Se consultan una vez: buscar elementos y crear consultas de medios en cada fotograma es trabajo que sobra.
  const touchEl = $('touch');
  const touchButtons = [...touchEl.querySelectorAll<HTMLElement>('[data-role]')];
  const knobEl = $('knob');
  const knobThumb = knobEl.firstElementChild as HTMLElement;
  const coarse = matchMedia('(pointer: coarse)');
  // Pantallas de alta frecuencia (120/144 Hz): se dibuja a unos 60 fotogramas por segundo. Más no se nota tanto
  // y el doble de trabajo calienta el móvil, que acaba bajando la velocidad. En pantallas de 60 Hz no hace nada.
  let rawPrevious = 0, refresh = 16.7;
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    if (rawPrevious) {
      const gap = now - rawPrevious;
      if (gap > 2 && gap < 40) refresh += (gap - refresh) * 0.1;
    }
    rawPrevious = now;
    if (previous && refresh < 9.5 && now - previous < 1000 / 60 - refresh / 2) return;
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
        if (settings.quality === 'auto' && slowWindows >= 2 && view.quality < QUALITY.length - 1) {
          view.setQuality(view.quality + 1);
          qualityDrops++;
          slowWindows = 0;
        }
        recent = new FrameStats();
      }
    }
    heartbeat.tick(dt);
    const before = performance.now();
    tick(dt);
    if (state === 'play') cpu.add(performance.now() - before);
    perfClock += dt;
    if (settings.perf && perfClock > 0.5) {
      perfClock = 0;
      const i = view.renderer.info;
      $('perf').textContent = `${frames.fps.toFixed(0)} FPS · p95 ${frames.percentile(0.95)} ms · tirones ${frames.hitches}\n` +
        `${VERSION_NAMES[version]} · ×${view.pixelRatio} ${canvas.width}×${canvas.height} · ${i.render.calls} llamadas · ${(i.render.triangles / 1000).toFixed(0)}k tri · ${view.particles} part.`;
    }
    // Los botones de la prueba se apagan al pulsar pausa.
    if (testing && state === 'pause') { endTest(false); show(); }
    for (const b of touchButtons) {
      const held = controls.isHeld(b.dataset.role!);
      if (b.classList.contains('held') !== held) b.classList.toggle('held', held);
    }
    const knob = controls.knob();
    if (!knob !== knobEl.hidden) knobEl.hidden = !knob;
    if (knob) {
      const left = `${Math.max(90, knob.origin)}px`;
      if (knobEl.style.left !== left) knobEl.style.left = left;
      const shift = `translateX(${Math.max(-60, Math.min(60, knob.x - knob.origin))}px)`;
      if (knobThumb.style.transform !== shift) knobThumb.style.transform = shift;
    }
    // Con mando o teclado los botones se ocultan, pero la capa sigue atenta: un toque los recupera.
    const ghost = controls.source !== 'tactil' || !coarse.matches;
    if (touchEl.classList.contains('ghost') !== ghost) touchEl.classList.toggle('ghost', ghost);
  };

  // Gancho para las capturas automáticas: ?captura detiene el bucle y permite avanzar el reloj a mano.
  if (params.has('captura')) {
    (window as unknown as { sd: unknown }).sd = {
      world, view, rig, tick, play, startTest, report,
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
