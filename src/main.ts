import './style.css';
import { TougeSoundEngine } from './audio/soundEngine';
import { TougeActorsRenderer } from './game/actorsRenderer';
import { FlightRecorder } from './game/flightRecorder';
import { InputManager } from './game/input';
import { GAME_MODES, GameModeId, getModeConfig, MAP_RIVALS } from './game/modes';
import { TougeSceneManager } from './game/sceneManager';
import { TougeActorsManager } from './game/trafficAndRival';
import { DriftVFX } from './game/vfx';
import { FastBoatDriftCar } from './physics/fastBoatPhysics';
import { getMapConfig, TOUGE_MAPS, TougeMapId } from './physics/maps';
import { courseConfig, practiceStarts, WestboundRoute7 } from './physics/route7';
import { TougeTrack } from './physics/track';
import { loadSavedTuning, PhysicsTuningParams } from './physics/tuningParams';
import { AssistMode, EngineSpecId, TrackData, TransmissionMode } from './physics/types';
import { TougeHUD } from './ui/hud';
import { TuningPanel } from './ui/tuningPanel';

async function bootstrap() {
  const viewport = document.getElementById('viewport')!;
  const startOverlay = document.getElementById('start-overlay')!;
  const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
  const btnRetry = document.getElementById('btn-retry') as HTMLButtonElement;

  const btnDayNight = document.getElementById('btn-daynight') as HTMLButtonElement;
  const btnEngine = document.getElementById('btn-engine') as HTMLButtonElement;
  const btnAssist = document.getElementById('btn-assist') as HTMLButtonElement;
  const btnTrans = document.getElementById('btn-trans') as HTMLButtonElement;
  const btnHairpins = document.getElementById('btn-hairpins') as HTMLButtonElement;
  const btnTuning = document.getElementById('btn-tuning') as HTMLButtonElement;
  const btnEurobeat = document.getElementById('btn-eurobeat') as HTMLButtonElement;
  const btnSound = document.getElementById('btn-sound') as HTMLButtonElement;
  const hudMapSwitcher = document.getElementById('hud-map-switcher')!;
  const hudModeSwitcher = document.getElementById('hud-mode-switcher')!;
  const hudNpcCountEl = document.getElementById('hud-npc-count')!;
  const npcPresetButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#hud-npc-picker .npc-chip[data-npc], #start-npc-bar .npc-chip[data-npc]')
  );
  const btnNpcMinus = document.getElementById('btn-npc-minus') as HTMLButtonElement | null;
  const btnNpcPlus = document.getElementById('btn-npc-plus') as HTMLButtonElement | null;
  const startModeGrid = document.getElementById('start-mode-grid')!;
  const startMapGrid = document.getElementById('start-map-grid')!;

  const loadStatus = document.getElementById('load-status')!;
  const setup = document.getElementById('race-options') as HTMLDetailsElement;
  const previewPanel = startOverlay.querySelector<HTMLElement>('.start-card')!;
  const params = new URLSearchParams(location.search);
  const requestedMap = params.get('map');
  let westbound = params.get('direction') !== 'east';
  const routeControls = [startMapGrid, hudMapSwitcher].map(grid => {
    const row = document.createElement('div');
    row.className = 'route-controls';
    row.hidden = true;
    const direction = document.createElement('select');
    direction.setAttribute('aria-label', '龍翔道行車方向');
    direction.add(new Option('西行 · 往葵涌', 'west'));
    direction.add(new Option('東行 · 往觀塘', 'east'));
    const start = document.createElement('select');
    start.setAttribute('aria-label', '西行起點');
    start.add(new Option('全程 · 九龍灣起步', ''));
    for (const stop of practiceStarts) start.add(new Option('練習 · ' + stop.label, stop.id));
    row.append(direction, start);
    grid.after(row);
    direction.onchange = () => {
      direction.blur();
      void selectMap('lungcheung', currentModeId, direction.value === 'west');
    };
    start.onchange = () => {
      start.blur();
      chooseSection(start.value);
    };
    return { row, direction, start };
  });
  let currentMapId: TougeMapId = TOUGE_MAPS.find(m => m.id === requestedMap)?.id ?? 'akina';
  let currentModeId: GameModeId = 'duel-1v1';

  // Build both sets of controls from the same catalogue.
  const hudModeButtons: HTMLButtonElement[] = [];
  const startModeButtons: HTMLButtonElement[] = [];
  for (const gm of GAME_MODES) {
    const mChip = document.createElement('button');
    mChip.className = 'mode-chip' + (gm.id === currentModeId ? ' active' : '');
    mChip.dataset.mode = gm.id;
    mChip.textContent = gm.shortLabel;
    mChip.title = `${gm.nameZh} — ${gm.description}`;
    hudModeSwitcher.appendChild(mChip);
    hudModeButtons.push(mChip);

    const mCard = document.createElement('button');
    mCard.className = 'mode-option' + (gm.id === currentModeId ? ' active' : '');
    mCard.dataset.mode = gm.id;
    mCard.textContent = gm.shortLabel;
    mCard.title = gm.description;
    startModeGrid.appendChild(mCard);
    startModeButtons.push(mCard);
  }

  const hudMapButtons: HTMLButtonElement[] = [];
  const startMapButtons: HTMLButtonElement[] = [];
  for (const m of TOUGE_MAPS) {
    const rival = MAP_RIVALS[m.id];
    const chip = document.createElement('button');
    chip.className = 'map-chip' + (m.id === currentMapId ? ' active' : '');
    chip.dataset.map = m.id;
    chip.textContent = m.shortLabel;
    chip.title = `${m.nameZh} (${m.lengthLabel}) • VS ${rival.driverZh} ${rival.carName}`;
    hudMapSwitcher.appendChild(chip);
    hudMapButtons.push(chip);

    const card = document.createElement('button');
    card.className = 'stage-option' + (m.id === currentMapId ? ' active' : '');
    card.dataset.map = m.id;
    card.title = m.summary;
    card.innerHTML = `
      <strong>${m.shortLabel}</strong>
      <span class="stage-len">${m.lengthLabel}</span>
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

  async function loadCourse(id: TougeMapId, west: boolean) {
    const base = new TougeTrack(await loadTrackData(id));
    return id === 'lungcheung' && west ? new WestboundRoute7(base) : base;
  }

  let currentEngine: EngineSpecId = 'stock-4age';
  let currentAssist: AssistMode = 'sat-assist';
  let currentTrans: TransmissionMode = 'auto';
  let switchingMap = false;

  // A shared stage URL loads only that course.
  const initialCfg = courseConfig(currentMapId, westbound);
  setSelectorsDisabled(true);
  let track = await loadCourse(currentMapId, westbound);
  let trackData = track.data;

  // 2. Initialize Fast-Boat Momentum Drift Physics Engine, 1v1 Rival & NPC Traffic, Three.js Scene, VFX, Audio & HUD
  let activeTuning: PhysicsTuningParams = loadSavedTuning();
  let car = new FastBoatDriftCar(track);
  car.tuning = { ...activeTuning };
  const actors = new TougeActorsManager(track, currentMapId, currentModeId);
  const sceneMgr = new TougeSceneManager(viewport);
  const actorsRenderer = new TougeActorsRenderer(sceneMgr.scene);
  const vfx = new DriftVFX(sceneMgr.scene);
  const sound = new TougeSoundEngine();
  const hud = new TougeHUD(trackData);
  const recorder = new FlightRecorder();
  const tuningPanel = new TuningPanel(activeTuning, (nextParams) => {
    activeTuning = { ...nextParams };
    car.tuning = { ...activeTuning };
  });

  applyHighwaySpec();
  await sceneMgr.loadBlenderAssets(track, initialCfg);
  actorsRenderer.syncConfiguration(actors, sceneMgr.trafficDetails);
  actorsRenderer.setTimeOfDay(sceneMgr.timeOfDay);
  actorsRenderer.update(actors, car.x, car.z, 0);
  hud.setTrack(trackData, initialCfg);
  btnHairpins.textContent = initialCfg.jumpLabel;
  sceneMgr.snapCamera(car);

  let started = false;
  let previewDirty = true;
  window.addEventListener('resize', () => { previewDirty = true; });

  function beginDriving() {
    started = true;
    sceneMgr.setPreviewInset(0);
    document.body.classList.remove('selecting');
    startOverlay.classList.add('hidden');
    sound.unlock();
  }

  function setSelectorsDisabled(disabled: boolean) {
    for (const btn of [...hudMapButtons, ...startMapButtons, ...hudModeButtons, ...startModeButtons,
      ...npcPresetButtons, ...routeControls.flatMap(c => [c.direction, c.start]), btnStart, btnHairpins, btnNpcMinus, btnNpcPlus]) {
      if (btn) btn.disabled = disabled;
    }
  }

  let statusTimer = 0;
  function showStatus(message: string, timeout = 0) {
    window.clearTimeout(statusTimer);
    loadStatus.hidden = !message;
    loadStatus.textContent = message;
    if (timeout) statusTimer = window.setTimeout(() => { loadStatus.hidden = true; }, timeout);
  }

  const input = new InputManager(() => {
    sound.unlock();
  });

  function syncMapSelectorUI(mapId: TougeMapId) {
    for (const b of [...hudMapButtons, ...startMapButtons, ...hudModeButtons, ...startModeButtons]) {
      const selected = b.dataset.map === mapId || b.dataset.mode === currentModeId;
      b.classList.toggle('active', selected);
      b.setAttribute('aria-pressed', String(selected));
    }
    previewDirty = true;
    const cfg = courseConfig(mapId, westbound);
    for (const { row, direction, start } of routeControls) {
      row.hidden = mapId !== 'lungcheung';
      direction.value = westbound ? 'west' : 'east';
      start.hidden = !westbound;
    }
    const route = courseConfig('lungcheung', westbound);
    startMapGrid.querySelector('[data-map="lungcheung"] .stage-len')!.textContent = route.lengthLabel;
    hudMapSwitcher.querySelector<HTMLElement>('[data-map="lungcheung"]')!.title =
      route.nameZh + ' (' + route.lengthLabel + ') • VS ' + MAP_RIVALS.lungcheung.driverZh;
    const modeCfg = getModeConfig(currentModeId);
    btnHairpins.textContent = cfg.jumpLabel;
    btnStart.textContent = '開始駕駛　START　❯';
    const stageNo = String(TOUGE_MAPS.findIndex(m => m.id === mapId) + 1).padStart(2, '0');
    document.getElementById('course-code')!.textContent = `STAGE  ${stageNo}    /    ${cfg.lengthLabel}`;
    document.getElementById('course-en')!.textContent = cfg.nameEn;
    const rival = MAP_RIVALS[mapId];
    document.getElementById('mode-hint')!.textContent = modeCfg.hasRival
      ? `VS  ${rival.driverZh}　${rival.carName}`
      : modeCfg.description;
    const startH1 = startOverlay.querySelector('h1');
    if (startH1) startH1.textContent = cfg.nameZh;
    document.title = `頭文字D — ${cfg.nameZh} | Fast-Boat Drift Simulator`;
    syncNpcSelectorUI();
  }

  function syncNpcSelectorUI() {
    const activeKey = actors.customNpcCount === null ? 'auto' : String(actors.customNpcCount);
    for (const b of npcPresetButtons) {
      b.classList.toggle('active', b.dataset.npc === activeKey);
    }
    hudNpcCountEl.textContent = `${actors.npcs.length}架`;
  }

  function applyNpcCountChoice(count: number | null) {
    previewDirty = true;
    actors.setCustomNpcCount(count, car.trackProj.s);
    actorsRenderer.syncConfiguration(actors, sceneMgr.trafficDetails);
    actorsRenderer.setTimeOfDay(sceneMgr.timeOfDay);
    actorsRenderer.update(actors, car.x, car.z, performance.now() * 0.001);
    syncNpcSelectorUI();
  }

  for (const btn of npcPresetButtons) {
    btn.addEventListener('click', () => {
      const val = btn.dataset.npc;
      if (val === 'auto') applyNpcCountChoice(null);
      else if (val !== undefined) applyNpcCountChoice(Number(val));
      btn.blur();
    });
  }
  btnNpcMinus?.addEventListener('click', () => {
    const cur = actors.customNpcCount ?? actors.npcs.length;
    applyNpcCountChoice(Math.max(0, cur - 5));
    btnNpcMinus.blur();
  });
  btnNpcPlus?.addEventListener('click', () => {
    const cur = actors.customNpcCount ?? actors.npcs.length;
    applyNpcCountChoice(Math.min(80, cur + 5));
    btnNpcPlus.blur();
  });

  function applyHighwaySpec() {
    const modeCfg = getModeConfig(currentModeId);
    car.highwaySpec = Boolean(modeCfg.highwayBoost || currentMapId === 'wangan' || currentMapId === 'lungcheung');
  }

  async function selectMode(modeId: GameModeId, restartRun: boolean) {
    if (switchingMap) return;
    const modeCfg = getModeConfig(modeId);
    // When picking Highway Rush while on a touge map, jump straight to a multi-lane highway (keep HK maps if already on HK!)
    if (
      modeCfg.preferredMap &&
      currentMapId !== modeCfg.preferredMap &&
      currentMapId !== 'lungcheung' &&
      currentMapId !== 'hkisland'
    ) {
      await selectMap(modeCfg.preferredMap, modeId);
      return;
    }
    currentModeId = modeId;
    setup.open = false;
    applyHighwaySpec();
    if (restartRun) {
      const stop = practiceStarts.find(entry => entry.id === routeControls[0].start.value);
      if (stop && track instanceof WestboundRoute7) car.startRun(track.atStation(stop.station));
      else car.resetToStart();
      vfx.clearSkidMarks();
      sceneMgr.snapCamera(car);
      recorder.reset();
    }
    actors.configure(track, currentMapId, currentModeId, car.trackProj.s);
    actorsRenderer.syncConfiguration(actors, sceneMgr.trafficDetails);
    actorsRenderer.setTimeOfDay(sceneMgr.timeOfDay);
    actorsRenderer.update(actors, car.x, car.z, 0);
    syncMapSelectorUI(currentMapId);
  }

  async function selectMap(mapId: TougeMapId, mode = currentModeId, west = westbound) {
    if (switchingMap || (mapId === currentMapId && west === westbound)) return;
    switchingMap = true;
    const cfg = courseConfig(mapId, west);
    setSelectorsDisabled(true);
    showStatus(`正在載入　${cfg.nameZh}…`);

    try {
      const nextTrack = await loadCourse(mapId, west);
      await sceneMgr.switchTrackScene(nextTrack, cfg);

      currentMapId = mapId;
      currentModeId = mode;
      westbound = west;
      trackData = nextTrack.data;
      track = nextTrack;

      const nextCar = new FastBoatDriftCar(nextTrack);
      nextCar.setEngineSpec(currentEngine);
      nextCar.assistMode = currentAssist;
      nextCar.setTransmissionMode(currentTrans);
      nextCar.tuning = { ...activeTuning };
      car = nextCar;
      applyHighwaySpec();

      vfx.clearSkidMarks();
      actors.configure(nextTrack, mapId, currentModeId, nextTrack.data.startS);
      actorsRenderer.syncConfiguration(actors, sceneMgr.trafficDetails);
      actorsRenderer.setTimeOfDay(sceneMgr.timeOfDay);
      actorsRenderer.update(actors, car.x, car.z, 0);
      hud.setTrack(trackData, cfg);
      sceneMgr.snapCamera(car);
      recorder.reset();
      setup.open = false;
      syncSection('');
      showStatus('');
    } catch (err) {
      console.error('Could not load stage', cfg.id, err);
      showStatus(`${cfg.nameZh} 載入失敗，請重新選擇賽道。`, 5000);
    } finally {
      switchingMap = false;
      setSelectorsDisabled(false);
      syncMapSelectorUI(currentMapId);
    }
  }

  for (const btn of [...hudMapButtons, ...startMapButtons]) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.map as TougeMapId;
      if (id) void selectMap(id);
    });
  }
  for (const btn of hudModeButtons) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.mode as GameModeId;
      if (id) void selectMode(id, true);
    });
  }
  for (const btn of startModeButtons) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.mode as GameModeId;
      if (id) void selectMode(id, false);
    });
  }

  function syncSection(id: string) {
    for (const { start } of routeControls) start.value = id;
    const url = new URL(location.href);
    url.searchParams.set('map', currentMapId);
    if (currentMapId === 'lungcheung') url.searchParams.set('direction', westbound ? 'west' : 'east');
    else url.searchParams.delete('direction');
    if (id) url.searchParams.set('section', id);
    else url.searchParams.delete('section');
    history.replaceState(null, '', url);
  }

  function chooseSection(id: string) {
    if (!(track instanceof WestboundRoute7) || switchingMap) return;
    const stop = practiceStarts.find(s => s.id === id);
    const target = stop ? track.atStation(stop.station) : track.data.startS;
    car.startRun(target);
    // A section jump repositions the same cars and keeps the existing meshes.
    actors.reset(target);
    actorsRenderer.update(actors, car.x, car.z, 0);
    vfx.clearSkidMarks();
    sceneMgr.snapCamera(car);
    if (started) recorder.reset();
    previewDirty = true;
    setup.open = false;
    syncSection(stop?.id ?? '');
  }

  if (params.has('section')) chooseSection(params.get('section')!);

  // Enable Start button once Blender models are loaded!
  setSelectorsDisabled(false);
  syncMapSelectorUI(currentMapId);

  btnStart.addEventListener('click', () => {
    beginDriving();
    recorder.reset();
  });

  btnRetry.addEventListener('click', () => {
    if (track instanceof WestboundRoute7) syncSection('');
    car.resetToStart();
    actors.reset(trackData.startS);
    vfx.clearSkidMarks();
    sceneMgr.snapCamera(car);
    recorder.reset();
  });

  // Quick-tuning controls
  function syncDayNightButton() {
    const isDay = sceneMgr.timeOfDay === 'day';
    btnDayNight.textContent = isDay ? 'DAY 日間 [L]' : 'NIGHT 夜間 [L]';
    btnDayNight.classList.toggle('active', isDay);
  }
  syncDayNightButton();

  btnDayNight.addEventListener('click', () => {
    const mode = sceneMgr.toggleTimeOfDay();
    actorsRenderer.setTimeOfDay(mode);
    syncDayNightButton();
    btnDayNight.blur();
  });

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

  // Jump straight to the stage's signature Hairpin / small-street zone!
  btnHairpins.addEventListener('click', () => {
    if (track instanceof WestboundRoute7) {
      chooseSection('wong-tai-sin');
      return;
    }
    const cfg = getMapConfig(currentMapId);
    const matchedSection = cfg.jumpSectionMatch
      ? trackData.points.find((p) => p.section.includes(cfg.jumpSectionMatch!))
      : undefined;
    const firstHairpin = matchedSection ?? trackData.points.find((p) => p.isHairpin);
    const targetS = firstHairpin
      ? Math.max(trackData.startS, matchedSection ? firstHairpin.s + 12 : firstHairpin.s - 65)
      : 360;
    car.startRun(targetS);
    actors.reset(targetS);
    vfx.clearSkidMarks();
    sceneMgr.snapCamera(car);
    recorder.reset();
    if (!started) beginDriving();
  });

  btnTuning.addEventListener('click', () => {
    tuningPanel.toggle();
    btnTuning.classList.toggle('active', tuningPanel.visible);
    btnTuning.blur();
  });
  document.getElementById('btn-tuning-close')?.addEventListener('click', () => {
    btnTuning.classList.remove('active');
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
  let fpsFrameCount = 0;
  let fpsWindowStart = lastTime;
  let currentFps = 60;

  function tick(now: number) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    fpsFrameCount++;
    const fpsElapsed = now - fpsWindowStart;
    if (fpsElapsed >= 400) {
      currentFps = Math.round((fpsFrameCount * 1000) / fpsElapsed);
      fpsFrameCount = 0;
      fpsWindowStart = now;
    }

    const actions = input.consumeActions();
    if (switchingMap) return;
    if (actions.toggleDayNight || actions.toggleHeadlights || actions.cycleCamera) previewDirty = true;
    if (actions.toggleHeadlights) sceneMgr.toggleHeadlights();
    if (actions.toggleDayNight) {
      const mode = sceneMgr.toggleTimeOfDay();
      actorsRenderer.setTimeOfDay(mode);
      syncDayNightButton();
    }
    if (actions.cycleCamera) sceneMgr.cycleCamera();
    if (actions.toggleTelemetry) hud.toggleTelemetry();
    if (actions.toggleTuning) {
      tuningPanel.toggle();
      btnTuning.classList.toggle('active', tuningPanel.visible);
    }
    if (actions.resetStart && started) {
      if (track instanceof WestboundRoute7) syncSection('');
      car.resetToStart();
      actors.reset(trackData.startS);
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

    // The selector is a still view. Avoid rendering a full race behind the menu.
    if (!started) {
      if (previewDirty) {
        previewDirty = false;
        const inset = window.matchMedia('(min-width: 900px)').matches ? previewPanel.offsetWidth : 0;
        sceneMgr.setPreviewInset(inset);
        sceneMgr.snapCamera(car);
        sceneMgr.update(0.05, car, 0);
      }
      return;
    }
    const controls = input.readControls();
    car.update(dt, controls);
    actors.update(dt, car, true);
    recorder.record(dt, controls, car);
    const tel = car.getTelemetry();
    const actorsSnap = actors.getHudSnapshot(car);

    for (const ev of actors.npcSparkEvents) {
      vfx.spawnSparksAt(ev.x, ev.y, ev.z, ev.intensity);
    }
    actorsRenderer.update(actors, car.x, car.z, now * 0.001);
    sceneMgr.update(dt, car, controls.brake);
    vfx.update(
      dt,
      car.wheels,
      car.yaw,
      car.backfirePulse,
      sceneMgr.getExhaustWorldPosition(),
      car.sparkPulse,
      car.x,
      car.y,
      car.z,
      car.airHeight
    );

    sound.update(dt, tel, controls.throttle);

    hud.update(
      tel,
      car.x,
      car.z,
      car.yaw,
      sceneMgr.headlightsOn,
      actorsSnap,
      currentFps,
      sceneMgr.timeOfDay === 'night',
      car.isAirborne || car.crashSeverity > 0.35,
      car.practiceRun
    );
    if (tuningPanel.visible) {
      tuningPanel.drawCurve(tel.speedKmh, tel.isDrifting);
    }
  }

  requestAnimationFrame(tick);
}

bootstrap().catch((err) => {
  console.error('Failed to start Initial D Touge Simulator:', err);
  const btn = document.getElementById('btn-start');
  if (btn instanceof HTMLButtonElement) {
    btn.textContent = '載入失敗 · 重新載入';
    btn.disabled = false;
    btn.onclick = () => location.reload();
  }
});
