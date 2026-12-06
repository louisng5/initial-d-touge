import './style.css';
import { TougeSoundEngine } from './audio/soundEngine';
import { FlightRecorder } from './game/flightRecorder';
import { InputManager } from './game/input';
import { TougeSceneManager } from './game/sceneManager';
import { DriftVFX } from './game/vfx';
import { FastBoatDriftCar } from './physics/fastBoatPhysics';
import { getMapConfig, TOUGE_MAPS, TougeMapId } from './physics/maps';
import { TougeTrack } from './physics/track';
import { AssistMode, EngineSpecId, TrackData, TransmissionMode } from './physics/types';
import { TougeHUD } from './ui/hud';

async function bootstrap() {
  const viewport = document.getElementById('viewport')!;
  const startOverlay = document.getElementById('start-overlay')!;
  const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
  const btnRetry = document.getElementById('btn-retry') as HTMLButtonElement;

  const btnEngine = document.getElementById('btn-engine') as HTMLButtonElement;
  const btnAssist = document.getElementById('btn-assist') as HTMLButtonElement;
  const btnTrans = document.getElementById('btn-trans') as HTMLButtonElement;
  const btnHairpins = document.getElementById('btn-hairpins') as HTMLButtonElement;
  const btnEurobeat = document.getElementById('btn-eurobeat') as HTMLButtonElement;
  const btnSound = document.getElementById('btn-sound') as HTMLButtonElement;
  const hudMapSwitcher = document.getElementById('hud-map-switcher')!;
  const startMapGrid = document.getElementById('start-map-grid')!;

  // Render all 7 Touge stages dynamically from TOUGE_MAPS (single source of truth!)
  const hudMapButtons: HTMLButtonElement[] = [];
  const startMapButtons: HTMLButtonElement[] = [];
  for (const m of TOUGE_MAPS) {
    const chip = document.createElement('button');
    chip.className = 'map-chip' + (m.id === 'akina' ? ' active' : '');
    chip.dataset.map = m.id;
    chip.textContent = m.shortLabel;
    chip.title = `${m.nameZh} (${m.lengthLabel}) — ${m.summary}`;
    hudMapSwitcher.appendChild(chip);
    hudMapButtons.push(chip);

    const card = document.createElement('button');
    card.className = 'stage-option' + (m.id === 'akina' ? ' active' : '');
    card.dataset.map = m.id;
    card.innerHTML = `
      <div class="stage-option-head">
        <strong>${m.nameZh}</strong>
        <span class="stage-len">${m.lengthLabel}</span>
      </div>
      <span>${m.badge} • ${m.summary}</span>
    `;
    startMapGrid.appendChild(card);
    startMapButtons.push(card);
  }

  const trackDataCache = new Map<TougeMapId, TrackData>();
  async function loadTrackData(mapId: TougeMapId): Promise<TrackData> {
    const cached = trackDataCache.get(mapId);
    if (cached) return cached;
    const cfg = getMapConfig(mapId);
    const resp = await fetch(cfg.dataUrl);
    if (!resp.ok) throw new Error(`無法載入地圖資料 ${cfg.dataUrl}`);
    const data = (await resp.json()) as TrackData;
    trackDataCache.set(mapId, data);
    return data;
  }

  let currentMapId: TougeMapId = 'akina';
  let currentEngine: EngineSpecId = 'stock-4age';
  let currentAssist: AssistMode = 'sat-assist';
  let currentTrans: TransmissionMode = 'auto';
  let switchingMap = false;

  // 1. Load initial Mt. Akina physics JSON
  const initialCfg = getMapConfig(currentMapId);
  let trackData = await loadTrackData(currentMapId);
  let track = new TougeTrack(trackData);

  // 2. Initialize Fast-Boat Momentum Drift Physics Engine, Three.js Scene, Drift VFX, Audio & HUD
  let car = new FastBoatDriftCar(track);
  const sceneMgr = new TougeSceneManager(viewport);
  const vfx = new DriftVFX(sceneMgr.scene);
  const sound = new TougeSoundEngine();
  const hud = new TougeHUD(trackData);
  const recorder = new FlightRecorder();

  // Load Blender .glb models (AE86 Panda Trueno + Mt. Akina Downhill Course)
  await sceneMgr.loadBlenderAssets(trackData.lamps, initialCfg);
  hud.setTrack(trackData, initialCfg);
  btnHairpins.textContent = initialCfg.jumpLabel;
  sceneMgr.snapCamera(car);

  let started = false;

  const input = new InputManager(() => {
    sound.unlock();
  });

  function syncMapSelectorUI(mapId: TougeMapId) {
    for (const b of hudMapButtons) {
      b.classList.toggle('active', b.dataset.map === mapId);
    }
    for (const b of startMapButtons) {
      b.classList.toggle('active', b.dataset.map === mapId);
    }
    const cfg = getMapConfig(mapId);
    btnHairpins.textContent = cfg.jumpLabel;
    btnStart.textContent = `START ${cfg.shortLabel} • 開始下坡`;
  }

  async function selectMap(mapId: TougeMapId, keepStarted: boolean) {
    if (switchingMap || (mapId === currentMapId && keepStarted)) return;
    switchingMap = true;
    const cfg = getMapConfig(mapId);
    btnStart.disabled = true;
    btnStart.textContent = `正在載入 ${cfg.nameZh}...`;

    try {
      const nextData = await loadTrackData(mapId);
      const nextTrack = new TougeTrack(nextData);
      await sceneMgr.switchTrackScene(cfg.modelUrl, nextData.lamps, cfg);

      currentMapId = mapId;
      trackData = nextData;
      track = nextTrack;

      const nextCar = new FastBoatDriftCar(nextTrack);
      nextCar.setEngineSpec(currentEngine);
      nextCar.assistMode = currentAssist;
      nextCar.setTransmissionMode(currentTrans);
      car = nextCar;

      vfx.clearSkidMarks();
      hud.setTrack(trackData, cfg);
      sceneMgr.snapCamera(car);
      recorder.reset();
      syncMapSelectorUI(mapId);
      if (keepStarted) {
        started = true;
        startOverlay.classList.add('hidden');
      }
    } finally {
      switchingMap = false;
      btnStart.disabled = false;
      syncMapSelectorUI(currentMapId);
    }
  }

  for (const btn of hudMapButtons) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.map as TougeMapId;
      if (id) void selectMap(id, true);
    });
  }
  for (const btn of startMapButtons) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.map as TougeMapId;
      if (id) void selectMap(id, false);
    });
  }

  // Enable Start button once Blender models are loaded!
  btnStart.disabled = false;
  syncMapSelectorUI(currentMapId);

  btnStart.addEventListener('click', () => {
    sound.unlock();
    started = true;
    recorder.reset();
    startOverlay.classList.add('hidden');
  });

  btnRetry.addEventListener('click', () => {
    car.resetToStart();
    vfx.clearSkidMarks();
    sceneMgr.snapCamera(car);
    recorder.reset();
  });

  // Quick-tuning controls
  btnEngine.addEventListener('click', () => {
    currentEngine = currentEngine === 'stock-4age' ? 'group-a-20v' : 'stock-4age';
    car.setEngineSpec(currentEngine);
    btnEngine.textContent =
      currentEngine === 'stock-4age' ? '4A-GE 16V (7.8k)' : 'Group A 20V (11k RPM)';
    btnEngine.classList.toggle('active', currentEngine === 'group-a-20v');
  });

  btnAssist.addEventListener('click', () => {
    currentAssist = currentAssist === 'sim' ? 'sat-assist' : 'sim';
    car.assistMode = currentAssist;
    btnAssist.textContent = currentAssist === 'sim' ? 'PRO BOAT' : 'FAST BOAT';
    btnAssist.classList.toggle('active', currentAssist === 'sat-assist');
  });

  btnTrans.addEventListener('click', () => {
    currentTrans = currentTrans === 'auto' ? 'manual' : 'auto';
    car.setTransmissionMode(currentTrans);
    btnTrans.textContent = currentTrans === 'auto' ? 'AUTO' : 'MANUAL (E/Q)';
    btnTrans.classList.toggle('active', currentTrans === 'manual');
  });

  // Jump straight to the approach before the stage's signature Hairpin zone!
  btnHairpins.addEventListener('click', () => {
    const firstHairpin = trackData.points.find((p) => p.isHairpin);
    const targetS = firstHairpin ? Math.max(trackData.startS, firstHairpin.s - 65) : 360;
    car.resetAtS(targetS);
    vfx.clearSkidMarks();
    sceneMgr.snapCamera(car);
    recorder.reset();
    started = true;
    startOverlay.classList.add('hidden');
    sound.unlock();
  });

  btnEurobeat.addEventListener('click', () => {
    sound.unlock();
    sound.eurobeatEnabled = !sound.eurobeatEnabled;
    btnEurobeat.textContent = sound.eurobeatEnabled ? 'EUROBEAT ON' : 'EUROBEAT OFF';
    btnEurobeat.classList.toggle('active', sound.eurobeatEnabled);
  });

  btnSound.addEventListener('click', () => {
    sound.unlock();
    sound.setEnabled(!sound.enabled);
    btnSound.textContent = sound.enabled ? 'SFX ON' : 'SFX MUTED';
    btnSound.classList.toggle('active', sound.enabled);
  });

  // Main 60-120fps render loop
  let lastTime = performance.now();

  function tick(now: number) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    const actions = input.consumeActions();
    if (actions.toggleHeadlights) sceneMgr.toggleHeadlights();
    if (actions.cycleCamera) sceneMgr.cycleCamera();
    if (actions.toggleTelemetry) hud.toggleTelemetry();
    if (actions.resetStart) {
      car.resetToStart();
      vfx.clearSkidMarks();
      sceneMgr.snapCamera(car);
      recorder.reset();
    }
    if (actions.resetOnTrack) {
      car.resetAtS(car.trackProj.s);
      sceneMgr.snapCamera(car);
    }
    if (actions.shiftUp) car.shiftUp();
    if (actions.shiftDown) car.shiftDown();
    if (actions.toggleMute) {
      sound.setEnabled(!sound.enabled);
      btnSound.textContent = sound.enabled ? 'SFX ON' : 'SFX MUTED';
      btnSound.classList.toggle('active', sound.enabled);
    }

    const controls = started
      ? input.readControls()
      : { throttle: 0, brake: 0, steer: 0, handbrake: 1, clutch: 1 };

    if (started && !switchingMap) {
      car.update(dt, controls);
      recorder.record(dt, controls, car);
    }
    const tel = car.getTelemetry();

    sceneMgr.update(dt, car, controls.brake);
    vfx.update(dt, car.wheels, car.yaw, car.backfirePulse, sceneMgr.getExhaustWorldPosition());

    if (started && !switchingMap) {
      sound.update(dt, tel, controls.throttle);
    }

    hud.update(tel, car.x, car.z, car.yaw, sceneMgr.headlightsOn);
  }

  requestAnimationFrame(tick);
}

bootstrap().catch((err) => {
  console.error('Failed to start Initial D Touge Simulator:', err);
  const btn = document.getElementById('btn-start');
  if (btn) btn.textContent = `載入失敗: ${err instanceof Error ? err.message : String(err)}`;
});
