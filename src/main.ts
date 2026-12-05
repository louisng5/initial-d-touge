import './style.css';
import { TougeSoundEngine } from './audio/soundEngine';
import { FlightRecorder } from './game/flightRecorder';
import { InputManager } from './game/input';
import { TougeSceneManager } from './game/sceneManager';
import { DriftVFX } from './game/vfx';
import { JoltDriftCar } from './physics/joltVehicle';
import { TougeTrack } from './physics/track';
import { EngineSpecId, TrackData } from './physics/types';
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

  // 1. Load exact Blender-exported Akina track physics JSON
  const trackResp = await fetch('/data/track_data.json');
  const trackData = (await trackResp.json()) as TrackData;
  const track = new TougeTrack(trackData);

  // 2. Initialize Jolt Physics (C++/WASM) Vehicle Engine, Three.js Scene, Drift VFX, Audio & HUD
  const sceneMgr = new TougeSceneManager(viewport);
  const vfx = new DriftVFX(sceneMgr.scene);
  const sound = new TougeSoundEngine();
  const hud = new TougeHUD(trackData);
  const recorder = new FlightRecorder();

  // Initialize Jolt Physics WASM + load Blender .glb models in parallel!
  const [car] = await Promise.all([
    JoltDriftCar.create(track),
    sceneMgr.loadBlenderAssets(trackData.lamps),
  ]);
  sceneMgr.snapCamera(car);

  let started = false;
  let currentEngine: EngineSpecId = 'stock-4age';

  const input = new InputManager(() => {
    sound.unlock();
  });

  // Enable Start button once Blender models are loaded!
  btnStart.disabled = false;
  btnStart.textContent = 'START DOWNHILL • 開始秋名山下坡';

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
    car.assistMode = car.assistMode === 'sim' ? 'sat-assist' : 'sim';
    btnAssist.textContent = car.assistMode === 'sim' ? 'JOLT RAW SIM' : 'JOLT + SAT';
    btnAssist.classList.toggle('active', car.assistMode === 'sat-assist');
  });

  btnTrans.addEventListener('click', () => {
    const nextMode = car.transmissionMode === 'auto' ? 'manual' : 'auto';
    car.setTransmissionMode(nextMode);
    btnTrans.textContent = nextMode === 'auto' ? 'AUTO' : 'MANUAL (E/Q)';
    btnTrans.classList.toggle('active', nextMode === 'manual');
  });

  // Jump straight to the approach before the legendary 5 Consecutive Hairpins!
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

  // Main 60-120fps render loop driving 240Hz fixed-timestep physics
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

    // Step 240Hz realistic Pacejka drift physics (hold cleanly in 1st gear while on Start screen)
    if (started) {
      car.update(dt, controls);
      recorder.record(dt, controls, car);
    }
    const tel = car.getTelemetry();

    // Update Three.js scene, articulated Blender AE86, dynamic lights & camera
    sceneMgr.update(dt, car, controls.brake);

    // Update Drift Smoke, Persistent Skid Marks & Exhaust Backfire Flame
    vfx.update(dt, car.wheels, car.yaw, car.backfirePulse, sceneMgr.getExhaustWorldPosition());

    // Update Procedural Web Audio Engine
    if (started) {
      sound.update(dt, tel, controls.throttle);
    }

    // Update Initial D HUD & 240Hz Telemetry
    hud.update(tel, car.x, car.z, car.yaw, sceneMgr.headlightsOn);
  }

  requestAnimationFrame(tick);
}

bootstrap().catch((err) => {
  console.error('Failed to start Initial D Touge Simulator:', err);
  const btn = document.getElementById('btn-start');
  if (btn) btn.textContent = `載入失敗: ${err instanceof Error ? err.message : String(err)}`;
});
