import { TougeTrack } from './track';
import { cloneDefaultTuning, PhysicsTuningParams } from './tuningParams';
import {
  AE86_SPEC,
  AssistMode,
  CarSpec,
  ControlInput,
  ENGINE_SPECS,
  EngineSpec,
  EngineSpecId,
  TrackProjection,
  TransmissionMode,
  WaterCupState,
  WheelId,
  WheelState,
} from './types';
import { CarTelemetry } from './carPhysics';

function expDecay(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Convert YXZ Euler angles (yaw around Y, pitch around X, roll around Z) to quaternion (qx, qy, qz, qw).
 * Matches Three.js `Euler(pitch, yaw, roll, 'YXZ')` 1:1.
 */
function eulerYXZToQuat(pitch: number, yaw: number, roll: number): [number, number, number, number] {
  const c1 = Math.cos(pitch * 0.5);
  const c2 = Math.cos(yaw * 0.5);
  const c3 = Math.cos(roll * 0.5);
  const s1 = Math.sin(pitch * 0.5);
  const s2 = Math.sin(yaw * 0.5);
  const s3 = Math.sin(roll * 0.5);

  const qx = s1 * c2 * c3 + c1 * s2 * s3;
  const qy = c1 * s2 * c3 - s1 * c2 * s3;
  const qz = c1 * c2 * s3 - s1 * s2 * c3;
  const qw = c1 * c2 * c3 + s1 * s2 * s3;
  return [qx, qy, qz, qw];
}

/**
 * Fast-Boat Momentum Drift Physics Engine for Initial D Mt. Akina Downhill.
 *
 * Designed specifically for intuitive, weighty, rewarding "fast speedboat on water" drifting:
 * - Direct, predictable heading control with smooth yaw inertia — release A/D and the boat locks straight (ZERO snap-spin or fishtailing).
 * - Real Newtonian momentum & finite lateral keel/tire grip (~1.02G cap): entering a 20m hairpin too fast washes wide into the outer wall,
 *   so you MUST brake before corners, pitch the nose early into the apex, and carve out on throttle ("propeller thrust along the nose").
 * - Glass-smooth 3D road elevation, downhill gravity, hairpin banking, chassis pitch/roll, and physical 14cm Akina drainage gutter hooking.
 */
export class FastBoatDriftCar {
  public readonly spec: CarSpec;
  public engineSpec: EngineSpec;
  public readonly track: TougeTrack;

  // 'sat-assist' = FAST BOAT (balanced grip & glide), 'sim' = PRO BOAT (deeper slide, tighter speed limit)
  public assistMode: AssistMode = 'sat-assist';
  public transmissionMode: TransmissionMode = 'auto';
  public highwaySpec = false;
  public tuning: PhysicsTuningParams = cloneDefaultTuning();

  // World pose (AE86_Root origin = road surface contact, matching Blender 1:1!)
  public x = 0;
  public y = 0;
  public z = 0;
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public qx = 0;
  public qy = 0;
  public qz = 0;
  public qw = 1;

  public yaw = 0;
  public pitch = 0;
  public roll = 0;
  public yawRate = 0;
  public roadPitch = 0;
  public roadRoll = 0;

  // Dynamic body pitch/roll & suspension heave (smooth visual lean like a speedboat banking on water!)
  private dynPitch = 0;
  private dynRoll = 0;
  private gutterRoll = 0;

  // Drivetrain & telemetry state
  public rpm = 1000;
  public gear = 1;
  private shiftCooldown = 0;
  public steerInputFiltered = 0;
  public effectiveSteer = 0;
  public latG = 0;
  public longG = 0;
  private prevLatG = 0;
  private prevLongG = 0;
  public prevThrottle = 0;
  private lastBrake = 0;
  private lastHandbrake = 0;
  private lastClutch = 0;
  private clutchKickBoost = 0;
  public backfirePulse = 0;
  public guardrailImpact = 0;

  // Dramatic 3D Airborne Crash & Rollover Physics (炒車飛起!)
  public airHeight = 0;
  public airVy = 0;
  public isAirborne = false;
  public crashPitch = 0;
  public crashPitchVel = 0;
  public crashRoll = 0;
  public crashRollVel = 0;
  public crashSeverity = 0;
  public sparkPulse = 0;
  private crashSettleTimer = 0;

  // Wheels [FL, FR, RL, RR] + exact local hub Y (0.295 rest, drops cleanly into recessed gutter!)
  public wheels: WheelState[];
  public wheelLocalY: [number, number, number, number] = [0.295, 0.295, 0.295, 0.295];
  public trackProj: TrackProjection;
  private trackHintIdx = 0;

  // Fujiwara Paper Cup Physics
  public waterCup: WaterCupState = {
    tiltX: 0,
    tiltZ: 0,
    velX: 0,
    velZ: 0,
    waterLevel: 100,
    spilling: false,
  };

  // Run timing & Drift scoring
  public lapTime = 0;
  public practiceRun = false;
  public bestLapTime: number | null = null;
  public runStarted = false;
  public runFinished = false;
  public driftScore = 0;
  public currentCombo = 0;
  public comboMultiplier = 1.0;
  public comboTimer = 0;
  public maxDriftAngle = 0;
  public driftAngleDeg = 0;
  public isDrifting = false;
  public isGutterHooked = false;

  public static readonly FIXED_DT = 1 / 120;

  constructor(
    track: TougeTrack,
    spec: CarSpec = AE86_SPEC,
    engineId: EngineSpecId = 'stock-4age'
  ) {
    this.track = track;
    this.spec = spec;
    this.engineSpec = ENGINE_SPECS[engineId];
    this.trackProj = track.sampleAtS(track.data.startS);
    this.wheels = this.createInitialWheels();
    this.resetToStart();
  }

  private createInitialWheels(): WheelState[] {
    const defs: { id: WheelId; isFront: boolean; isRight: boolean; lx: number; lz: number }[] = [
      { id: 'FL', isFront: true, isRight: false, lx: -0.68, lz: -1.22 },
      { id: 'FR', isFront: true, isRight: true, lx: 0.68, lz: -1.22 },
      { id: 'RL', isFront: false, isRight: false, lx: -0.68, lz: 1.18 },
      { id: 'RR', isFront: false, isRight: true, lx: 0.68, lz: 1.18 },
    ];
    return defs.map((d) => ({
      id: d.id,
      isFront: d.isFront,
      isRight: d.isRight,
      localX: d.lx,
      localZ: d.lz,
      steerAngle: 0,
      spinAngle: 0,
      omega: 0,
      compression: 0.072,
      compressionVel: 0,
      loadFz: (this.spec.mass * 9.81) / 4,
      slipRatio: 0,
      slipAngle: 0,
      fx: 0,
      fy: 0,
      sat: 0,
      muEffective: 1.05,
      inGutter: false,
      gutterForce: 0,
      surface: 'asphalt',
      tireTemp: 55,
      skidIntensity: 0,
      worldX: 0,
      worldY: 0,
      worldZ: 0,
    }));
  }

  public setEngineSpec(id: EngineSpecId) {
    this.engineSpec = ENGINE_SPECS[id];
  }

  public setTransmissionMode(mode: TransmissionMode) {
    this.transmissionMode = mode;
  }

  public shiftUp() {
    if (this.gear < this.spec.forwardGears.length) {
      this.gear = this.gear <= 0 ? 1 : this.gear + 1;
    }
  }

  public shiftDown() {
    if (this.gear > 1) {
      this.gear -= 1;
      if (this.rpm > this.engineSpec.redlineRpm * 0.6) {
        this.backfirePulse = 1.0;
      }
    } else if (this.gear === 1 && Math.hypot(this.vx, this.vz) < 2.5) {
      this.gear = -1;
    }
  }

  public resetToStart() {
    this.startRun(this.track.data.startS);
  }

  /** Start a fresh run. Recovering with Backspace only resets the pose. */
  public startRun(s: number) {
    this.practiceRun = s > this.track.data.startS;
    this.resetAtS(s);
    this.lapTime = 0;
    this.runStarted = false;
    this.runFinished = false;
    this.driftScore = 0;
    this.currentCombo = 0;
    this.comboMultiplier = 1.0;
    this.comboTimer = 0;
    this.maxDriftAngle = 0;
    this.waterCup = { tiltX: 0, tiltZ: 0, velX: 0, velZ: 0, waterLevel: 100, spilling: false };
  }

  public resetAtS(s: number) {
    const p = this.track.sampleAtS(s);
    this.x = p.centerX;
    this.y = p.elevationY;
    this.z = p.centerZ;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = -Math.atan2(p.fx, -p.fz);
    this.yawRate = 0;
    this.roadPitch = Math.atan(p.grade);
    this.roadRoll = p.bank;
    this.dynPitch = 0;
    this.dynRoll = 0;
    this.gutterRoll = 0;
    this.pitch = this.roadPitch;
    this.roll = this.roadRoll;
    [this.qx, this.qy, this.qz, this.qw] = eulerYXZToQuat(this.pitch, this.yaw, this.roll);

    this.rpm = this.engineSpec.idleRpm;
    this.gear = 1;
    this.shiftCooldown = 0;
    this.steerInputFiltered = 0;
    this.effectiveSteer = 0;
    this.latG = 0;
    this.longG = 0;
    this.prevLatG = 0;
    this.prevLongG = 0;
    this.prevThrottle = 0;
    this.lastBrake = 0;
    this.lastHandbrake = 0;
    this.lastClutch = 0;
    this.clutchKickBoost = 0;
    this.backfirePulse = 0;
    this.guardrailImpact = 0;
    this.airHeight = 0;
    this.airVy = 0;
    this.isAirborne = false;
    this.crashPitch = 0;
    this.crashPitchVel = 0;
    this.crashRoll = 0;
    this.crashRollVel = 0;
    this.crashSeverity = 0;
    this.sparkPulse = 0;
    this.crashSettleTimer = 0;
    this.driftAngleDeg = 0;
    this.isDrifting = false;
    this.isGutterHooked = false;
    this.trackProj = p;
    this.trackHintIdx = p.index;

    for (const w of this.wheels) {
      w.steerAngle = 0;
      w.omega = 0;
      w.slipRatio = 0;
      w.slipAngle = 0;
      w.skidIntensity = 0;
      w.inGutter = false;
      w.gutterForce = 0;
      w.loadFz = (this.spec.mass * 9.81) / 4;
      w.tireTemp = 55;
    }
    this.wheelLocalY = [0.295, 0.295, 0.295, 0.295];
    this.syncWheelsWorldPose(0);
  }

  public setWorldPose(x: number, y: number, z: number, yaw: number, vx = 0, vz = 0) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.vx = vx;
    this.vz = vz;
    this.yawRate = 0;
    this.trackProj = this.track.project(this.x, this.z, this.trackHintIdx);
    this.trackHintIdx = this.trackProj.index;
    this.y = Number.isFinite(y) ? Math.min(y, this.trackProj.elevationY) : this.trackProj.elevationY;
    this.roadPitch = Math.atan(this.trackProj.grade);
    this.roadRoll = this.trackProj.bank;
    this.pitch = this.roadPitch;
    this.roll = this.roadRoll;
    [this.qx, this.qy, this.qz, this.qw] = eulerYXZToQuat(this.pitch, this.yaw, this.roll);

    const speed = Math.hypot(vx, vz);
    this.gear = speed > 22 ? 3 : speed > 12 ? 2 : 1;
    const gearRatio = this.spec.forwardGears[this.gear - 1] * this.spec.finalDrive;
    this.rpm = clamp(((speed / 0.295) * 30 * gearRatio) / Math.PI, this.engineSpec.idleRpm, this.engineSpec.redlineRpm);
    for (const w of this.wheels) w.omega = speed / 0.295;
    this.syncWheelsWorldPose(0);
  }

  public update(frameDt: number, input: ControlInput) {
    const clampedDt = clamp(frameDt, 0.001, 0.05);
    // Synchronized sub-stepping (<= 1/120s per step) -> 100% butter-smooth at 60Hz and 120Hz ProMotion!
    const subSteps = Math.max(1, Math.min(4, Math.ceil(clampedDt / FastBoatDriftCar.FIXED_DT)));
    const subDt = clampedDt / subSteps;

    this.backfirePulse = Math.max(0, this.backfirePulse - clampedDt * 4.5);
    this.guardrailImpact = Math.max(0, this.guardrailImpact - clampedDt * 5.0);
    this.crashSeverity = Math.max(0, this.crashSeverity - clampedDt * 1.4);
    this.sparkPulse = Math.max(0, this.sparkPulse - clampedDt * 3.8);
    this.clutchKickBoost = Math.max(0, this.clutchKickBoost - clampedDt * 2.2);

    for (let i = 0; i < subSteps; i++) {
      this.step(subDt, input);
    }
  }

  public step(dt: number, rawInput: ControlInput) {
    const throttle = clamp(rawInput.throttle, 0, 1);
    const brake = clamp(rawInput.brake, 0, 1);
    const handbrake = clamp(rawInput.handbrake, 0, 1);
    const clutch = clamp(rawInput.clutch, 0, 1);
    const rawSteer = clamp(rawInput.steer, -1, 1);

    // Backfire on abrupt high-RPM lift-off
    if (this.prevThrottle > 0.72 && throttle < 0.15 && this.rpm > this.engineSpec.redlineRpm * 0.65) {
      this.backfirePulse = 1.0;
    }
    // Clutch kick release dumps a brief rear-slip pulse so you can widen a drift mid-corner!
    if (this.lastClutch > 0.5 && clutch < 0.2 && throttle > 0.5) {
      this.clutchKickBoost = 1.0;
    }
    this.prevThrottle = throttle;
    this.lastBrake = brake;
    this.lastHandbrake = handbrake;
    this.lastClutch = clutch;

    // 1. Decompose world velocity into boat-local forward & sideways-glide axes
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let vFwd = this.vx * fwdX + this.vz * fwdZ;
    let vRight = this.vx * rightX + this.vz * rightZ;
    const speed = Math.hypot(this.vx, this.vz);
    const beta = speed > 1.8 ? Math.atan2(vRight, Math.max(1.8, Math.abs(vFwd))) : 0;
    const absBeta = Math.abs(beta);

    // 2. Smooth Fast-Boat Heading Control (live-tunable via this.tuning!)
    const tp = this.tuning;
    const steerInRate = tp.steerInRate;
    const steerOutRate = tp.steerOutRate;
    this.steerInputFiltered = expDecay(
      this.steerInputFiltered,
      rawSteer,
      Math.abs(rawSteer) > 0.05 ? steerInRate : steerOutRate,
      dt
    );

    const isPro = this.assistMode === 'sim';
    // Realistic, bounded LINEAR speed-to-turn curve (all endpoints live-tunable!)
    const curSpeedKmh = speed * 3.6;
    const crawlRampMs = Math.max(0.5, tp.crawlRampKmh / 3.6);
    const lowSpeedRamp = clamp(speed / crawlRampMs, 0, 1);
    const curveSpan = Math.max(5.0, tp.curveHighKmh - tp.curveLowKmh);
    const speedT = clamp((curSpeedKmh - tp.curveLowKmh) / curveSpan, 0, 1);

    const driftIntensity = clamp((absBeta - 0.08) / 0.30, 0, 1);
    const gripTurnRate = tp.gripTurnLow + (tp.gripTurnHigh - tp.gripTurnLow) * speedT;
    const driftTurnRate = tp.driftTurnLow + (tp.driftTurnHigh - tp.driftTurnLow) * speedT;
    const baseTurnRate = gripTurnRate + (driftTurnRate - gripTurnRate) * driftIntensity;

    // Trail-brake / handbrake turn-in bonus (hard-capped at tp.maxYawRateCap!)
    const hbSpeedScale = 0.90 + (0.45 - 0.90) * speedT;
    const hbTurnMult =
      1.0 + (handbrake * tp.hbTurnBonus + brake * tp.brakeTurnBonus + this.clutchKickBoost * 0.18) * hbSpeedScale;
    const reverseSign = vFwd < -0.5 ? -1 : 1;

    // In Three.js (-Z forward, +X right), turning RIGHT (+steer) decreases yaw (yawRate < 0)
    const rawTargetYaw =
      -this.steerInputFiltered * baseTurnRate * hbTurnMult * lowSpeedRamp * reverseSign;
    const targetYawRate = clamp(rawTargetYaw, -tp.maxYawRateCap, tp.maxYawRateCap);

    // Boat-like rotational inertia (while airborne from a crash, yaw spins freely with slight air drag!)
    if (this.isAirborne) {
      this.yawRate *= Math.exp(-0.55 * dt);
      this.yaw += this.yawRate * dt;
    } else {
      const yawTrackRate = Math.abs(rawSteer) > 0.05 ? (isPro ? tp.yawTrackRate * 0.83 : tp.yawTrackRate) : 14.0;
      this.yawRate = expDecay(this.yawRate, targetYawRate, yawTrackRate, dt);
      this.yaw += this.yawRate * dt;
    }

    // Visual front wheel steering angle (follows player steer + natural counter-steer look during slides!)
    const visualMaxSteer = (34 * Math.PI) / 180;
    const baseSteerRad = this.steerInputFiltered * visualMaxSteer * (0.42 + 0.58 / (1 + (speed / 18) ** 2));
    const counterVisual = clamp(beta * 0.55, -0.45, 0.45);
    const wheelSteerRad = clamp(baseSteerRad + counterVisual * (1 - handbrake * 0.6), -0.68, 0.68);
    this.effectiveSteer = wheelSteerRad / 0.68;

    // Recompute local basis after yaw rotation so velocity vector carries real inertia (creating the boat drift!)
    const nFwdX = -Math.sin(this.yaw);
    const nFwdZ = -Math.cos(this.yaw);
    const nRightX = Math.cos(this.yaw);
    const nRightZ = -Math.sin(this.yaw);
    vFwd = this.vx * nFwdX + this.vz * nFwdZ;
    vRight = this.vx * nRightX + this.vz * nRightZ;

    // 3. Longitudinal Propulsion ("Propeller Thrust" along boat nose), Braking & Downhill Gravity!
    const isGroupA = this.engineSpec.id === 'group-a-20v';
    const hwAccelMult = this.highwaySpec ? 1.24 : 1.0;
    const maxAccelBase = (isGroupA ? tp.maxAccel * 1.28 : tp.maxAccel) * hwAccelMult;
    const maxSpeedMs = this.highwaySpec ? (isGroupA ? 68.0 : 62.5) : (isGroupA ? 52.0 : 44.5); // Up to 225-245 km/h on Wangan!
    const powerFade = clamp(1.0 - (Math.max(0, vFwd) / maxSpeedMs) ** 1.6, 0.08, 1.0);

    // Downhill gravity projected along car's forward vector!
    const roadGrade = this.trackProj.grade; // negative downhill on Mt. Akina
    const headingAlongRoad = nFwdX * this.trackProj.fx + nFwdZ * this.trackProj.fz;
    const gravityFwd = -9.81 * Math.sin(Math.atan(roadGrade)) * headingAlongRoad;

    // Forward engine thrust (clutch pressed disconnects drive)
    let aFwd = gravityFwd;
    const driveActive = clutch < 0.5;
    if (this.transmissionMode === 'auto' && brake > 0.2 && throttle < 0.05 && vFwd <= 0.35) {
      // Smooth auto reverse
      aFwd += -brake * 4.5;
      this.gear = -1;
    } else if (this.gear === -1 && this.transmissionMode === 'manual') {
      if (driveActive) aFwd -= throttle * 4.5;
      if (brake > 0) aFwd += Math.sign(-vFwd) * brake * 10.5;
    } else {
      if (driveActive && throttle > 0) {
        // Real propeller thrust along nose: drives cleanly forward AND carves sideways drifts!
        aFwd += throttle * maxAccelBase * powerFade;
      }
      // Engine braking & aerodynamic drag + gentle drift scrub
      const aeroDrag = 0.00052 * vFwd * Math.abs(vFwd);
      const rollDrag = 0.14 * Math.sign(vFwd);
      const engineBrake = (1 - throttle) * (driveActive ? 1.15 : 0.1) * Math.sign(vFwd);
      const driftScrub = Math.min(3.5, Math.abs(vRight) * tp.driftScrub) * Math.sign(vFwd);
      aFwd -= aeroDrag + (Math.abs(vFwd) > 0.1 ? rollDrag + engineBrake + driftScrub : 0);

      // Service brakes + Handbrake drag
      if (brake > 0 && Math.abs(vFwd) > 0.05) {
        aFwd -= Math.sign(vFwd) * brake * tp.brakeForce;
      }
      if (handbrake > 0 && Math.abs(vFwd) > 0.05) {
        aFwd -= Math.sign(vFwd) * handbrake * tp.handbrakeDrag;
      }
    }

    // 4. FAST-BOAT WATER-KEEL LATERAL MOMENTUM (Balanced Heading vs Movement-Direction Carving!)
    const baseKeelStiffness = isPro ? tp.keelStiffness * 0.76 : tp.keelStiffness;
    const baseMaxLatG = isPro ? tp.maxLatG * 0.86 : tp.maxLatG;

    // Progressive keel release past driftReleaseDeg or Space handbrake -> juicy boat drifts in hairpins!
    const releaseRad = (tp.driftReleaseDeg * Math.PI) / 180;
    const slideFactor = clamp((absBeta - releaseRad) / 0.34, 0, 1);
    const straightRecover = Math.abs(rawSteer) < 0.05 && handbrake < 0.1 ? 1.35 : 1.0;
    const driftSoften = slideFactor * (tp.driftSoften + throttle * 0.24) + this.clutchKickBoost * 0.38;
    const keelStiffness =
      handbrake > 0.1
        ? baseKeelStiffness * (1.0 - handbrake * tp.hbGripDrop)
        : baseKeelStiffness * Math.max(0.24, 1.0 - driftSoften) * straightRecover;

    const maxLatAccel =
      (handbrake > 0.1 ? baseMaxLatG * (1.0 - handbrake * 0.44) : baseMaxLatG * (1.0 - slideFactor * 0.10)) * 9.81;

    // Natural road banking gravity pulling slightly into the banked corner
    const bankGravityLat = -9.81 * Math.sin(this.trackProj.bank) * headingAlongRoad;

    // Linear keel drag opposing sideways velocity, strictly capped by Newtonian maxLatAccel!
    const rawLatAccel = -vRight * keelStiffness;
    let aRight = clamp(rawLatAccel, -maxLatAccel, maxLatAccel) + bankGravityLat;

    // 5. Real Akina Drainage Gutter Hook! (Extra centripetal pull + physical 14cm wheel drop when inside wheels drop in!)
    let gutterWheelsCount = 0;
    let gutterPull = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const alongFwd = -w.localZ;
      const wx = this.x + nRightX * w.localX + nFwdX * alongFwd;
      const wz = this.z + nRightZ * w.localX + nFwdZ * alongFwd;
      const surf = this.track.queryWheelSurface(wx, wz, this.trackHintIdx);
      w.surface = surf.surface;
      w.inGutter = surf.inGutter;
      if (surf.inGutter) {
        gutterWheelsCount++;
        // Gutter sidewall resists outward slide (+gutterSide pushes inward toward center!)
        const inwardDir = -surf.gutterSide; // left gutter (-1) pulls left (-1) or resists outward right (+1)
        const carRightVsTrack = nRightX * this.trackProj.rx + nRightZ * this.trackProj.rz;
        const outwardSlide = vRight * carRightVsTrack * (-inwardDir);
        const hookAccel = outwardSlide > -2.0 ? inwardDir * carRightVsTrack * 1.95 : 0;
        gutterPull += hookAccel;
        w.gutterForce = Math.abs(hookAccel) * this.spec.mass * 0.25;
      } else {
        w.gutterForce = 0;
      }
    }
    this.isGutterHooked = gutterWheelsCount > 0 && speed > 5.0;
    if (this.isGutterHooked) {
      aRight += clamp(gutterPull, -3.8, 3.8); // Up to +0.38G legendary Takumi gutter grip!
    }

    // Integrate local velocities -> world velocities (while airborne, only light air drag acts horizontally!)
    const prevVFwd = vFwd;
    const prevVRight = vRight;
    if (this.isAirborne) {
      const airDrag = Math.exp(-0.18 * dt);
      vFwd *= airDrag;
      vRight *= airDrag;
    } else {
      vFwd += aFwd * dt;
      vRight += aRight * dt;

      // Prevent brake from reversing direction when coming to a halt
      if (brake > 0 && throttle < 0.05 && prevVFwd > 0 && vFwd < 0 && this.gear !== -1) {
        vFwd = 0;
      }
      if (Math.abs(vFwd) < 0.03 && Math.abs(vRight) < 0.03 && throttle < 0.02 && brake > 0.1) {
        vFwd = 0;
        vRight = 0;
      }
    }

    this.vx = nFwdX * vFwd + nRightX * vRight;
    this.vz = nFwdZ * vFwd + nRightZ * vRight;

    // Advance position smoothly
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // 6. Project onto Akina 3D Track & Exact 4-Corner Oriented Bounding Box Guardrail Containment!
    // Project AE86 oriented half-extents (0.86m half-width x 2.16m half-length) onto track normal
    // so NO corner (front nose OR rear bumper, even perpendicular at 90°) can EVER clip outside the guardrail!
    this.trackProj = this.track.project(this.x, this.z, this.trackHintIdx);
    this.trackHintIdx = this.trackProj.index;

    const cosLat = Math.abs(nRightX * this.trackProj.rx + nRightZ * this.trackProj.rz);
    const sinLat = Math.abs(nFwdX * this.trackProj.rx + nFwdZ * this.trackProj.rz);
    const carLatExtent = cosLat * 0.86 + sinLat * 2.16;
    const maxLat = Math.max(1.2, this.track.data.guardrailOffset - carLatExtent - 0.08);

    if (Math.abs(this.trackProj.lateralOffset) > maxLat) {
      const side = Math.sign(this.trackProj.lateralOffset);
      const excess = Math.abs(this.trackProj.lateralOffset) - maxLat;
      // Push smoothly back so all 4 corners remain strictly inside the guardrail
      this.x -= this.trackProj.rx * side * excess;
      this.z -= this.trackProj.rz * side * excess;

      // Decompose velocity along track tangent & normal -> TRUE SPEED-PROPORTIONAL crash physics!
      // 50 km/h = realistic bumper scrape; 110 km/h = hop & roll; 200+ km/h = catastrophic sky-launch!
      const vTrackN = this.vx * this.trackProj.rx + this.vz * this.trackProj.rz;
      if (vTrackN * side > 0) {
        const impactSpeed = Math.abs(vTrackN);
        const totalImpactSpd = Math.hypot(this.vx, this.vz);
        const normalKmh = impactSpeed * 3.6;
        const totalKmh = totalImpactSpd * 3.6;
        // Effective crash energy speed (km/h): scales smoothly from gentle 40 km/h scrape to 240 km/h mega-wreck!
        const crashKmh = normalKmh + totalKmh * 0.28;

        if (impactSpeed > 1.5) {
          this.guardrailImpact = Math.max(this.guardrailImpact, clamp(crashKmh / 140, 0.12, 1.0));
          this.sparkPulse = Math.max(this.sparkPulse, clamp(crashKmh / 110, 0.2, 1.0));
        }

        if (crashKmh >= 78 && impactSpeed >= 4.2) {
          // QUADRATIC KINETIC ENERGY SCALING (E ~ v^2):
          // ~85 km/h -> u~0.10 -> small 0.3m hop & tip;
          // ~130 km/h -> u~0.42 -> 1.5m launch & roll;
          // ~200 km/h -> u~0.95 -> 9-12m Hollywood sky-launch & multi-flip!
          const u = clamp((crashKmh - 72) / 135, 0.05, 1.25);
          const u2 = u * u;
          const sev = clamp(u, 0.15, 1.0);
          this.crashSeverity = Math.max(this.crashSeverity, sev);

          const launchVy = clamp(2.4 + u2 * 21.5, 2.5, 24.0);
          if (this.airVy < launchVy * 0.85) {
            this.airVy = launchVy;
          }
          this.isAirborne = true;
          this.crashSettleTimer = 0.0;

          // Strong inward rebound & energy dissipation scaled by speed
          const vTrackT = (this.vx * this.trackProj.fx + this.vz * this.trackProj.fz) * (0.84 - sev * 0.26);
          const bouncedN = -vTrackN * (0.34 + sev * 0.28);
          this.vx = this.trackProj.fx * vTrackT + this.trackProj.rx * bouncedN;
          this.vz = this.trackProj.fz * vTrackT + this.trackProj.rz * bouncedN;

          // Proportional 3D angular tumble (barely tips at 85 km/h; insane multi-roll at 200 km/h!)
          this.crashRollVel += side * (1.6 + u * 13.0);
          this.crashPitchVel += (1.1 + u * 10.5) * (vFwd >= 0 ? 1 : -1);
          this.yawRate += -side * (1.2 + u * 9.5);

          // Spill Fujiwara water cup proportional to crash energy!
          this.waterCup.velX += -side * (2.5 + u * 10.0);
          this.waterCup.velZ += 2.0 + u * 8.0;
          this.waterCup.waterLevel = Math.max(0, this.waterCup.waterLevel - (4.0 + u * 26.0));
        } else {
          // Low-speed (< ~55-65 km/h) realistic fender scrape: stays grounded with minor jolt!
          const vTrackT = (this.vx * this.trackProj.fx + this.vz * this.trackProj.fz) * 0.89;
          const bouncedN = -vTrackN * 0.22;
          this.vx = this.trackProj.fx * vTrackT + this.trackProj.rx * bouncedN;
          this.vz = this.trackProj.fz * vTrackT + this.trackProj.rz * bouncedN;
          this.yawRate *= 0.45;
          if (impactSpeed > 2.2) {
            this.crashRollVel += side * clamp(impactSpeed * 0.16, 0.2, 0.85);
          }
        }
      }

      // Gentle wall-glance alignment only when grounded (don't suppress airborne spin!)
      if (!this.isAirborne) {
        const trackYaw = -Math.atan2(this.trackProj.fx, -this.trackProj.fz);
        let wallYawErr = trackYaw - this.yaw;
        while (wallYawErr > Math.PI) wallYawErr -= Math.PI * 2;
        while (wallYawErr < -Math.PI) wallYawErr += Math.PI * 2;
        if (Math.abs(wallYawErr) > 0.25 && Math.abs(wallYawErr) < 2.2) {
          this.yaw += Math.sign(wallYawErr) * Math.min(Math.abs(wallYawErr), 2.8 * dt);
        }
      }

      this.trackProj = this.track.project(this.x, this.z, this.trackHintIdx);
      this.trackHintIdx = this.trackProj.index;
    }

    // 7. EXACT 3D Road Surface Following (Front/Rear Wheelbase Sampling — NO flat car on steep slopes!)
    //    + Real 3D Vertical Airborne Gravity, Tarmac Bounce & Smooth Auto-Righting!
    // Note: trackProj.elevationY ALREADY includes banking (-lat * sin(bank))!
    const groundY = this.trackProj.elevationY;
    const prevY = this.y;

    if (this.airHeight > 0 || this.airVy > 0.05) {
      // Real ballistic gravity arc (snappy -21.5 m/s² for weighty movie-stunt feel!)
      this.airVy -= 21.5 * dt;
      this.airHeight += this.airVy * dt;
      this.crashPitch += this.crashPitchVel * dt;
      this.crashRoll += this.crashRollVel * dt;
      // Gentle rotational air drag
      this.crashPitchVel *= Math.exp(-0.55 * dt);
      this.crashRollVel *= Math.exp(-0.55 * dt);

      if (this.airHeight <= 0) {
        this.airHeight = 0;
        const landSpeed = Math.abs(this.airVy);
        if (landSpeed > 3.2) {
          // Heavy tarmac bounce + shower of sparks!
          this.airVy = landSpeed * 0.36;
          this.guardrailImpact = Math.max(this.guardrailImpact, clamp(landSpeed / 12, 0.25, 1.0));
          this.sparkPulse = Math.max(this.sparkPulse, clamp(landSpeed / 9, 0.35, 1.0));
          this.crashSeverity = Math.max(this.crashSeverity, clamp(landSpeed / 15, 0.2, 0.9));
          this.crashPitchVel *= 0.55;
          this.crashRollVel *= 0.55;
          this.vx *= 0.84;
          this.vz *= 0.84;
        } else {
          this.airVy = 0;
          this.isAirborne = false;
        }
      } else {
        this.isAirborne = this.airHeight > 0.08;
      }
    } else {
      this.isAirborne = false;
    }

    // Wrap crash angles into [-PI, PI] and smoothly self-right once landed so car never stays stuck upside-down!
    while (this.crashPitch > Math.PI) this.crashPitch -= Math.PI * 2;
    while (this.crashPitch < -Math.PI) this.crashPitch += Math.PI * 2;
    while (this.crashRoll > Math.PI) this.crashRoll -= Math.PI * 2;
    while (this.crashRoll < -Math.PI) this.crashRoll += Math.PI * 2;

    if (!this.isAirborne && (Math.abs(this.crashPitch) > 0.01 || Math.abs(this.crashRoll) > 0.01 || Math.abs(this.crashPitchVel) > 0.05 || Math.abs(this.crashRollVel) > 0.05)) {
      this.crashSettleTimer += dt;
      // Spring-damper back to upright wheels-down attitude (faster after 0.3s so flipped cars roll upright smoothly!)
      const kRight = this.crashSettleTimer > 0.30 ? 26.0 : 12.0;
      const dRight = this.crashSettleTimer > 0.30 ? 9.5 : 6.0;
      this.crashPitchVel += (-kRight * this.crashPitch - dRight * this.crashPitchVel) * dt;
      this.crashRollVel += (-kRight * this.crashRoll - dRight * this.crashRollVel) * dt;
      this.crashPitch += this.crashPitchVel * dt;
      this.crashRoll += this.crashRollVel * dt;
      if (Math.abs(this.crashPitch) < 0.015 && Math.abs(this.crashPitchVel) < 0.08) {
        this.crashPitch = 0;
        this.crashPitchVel = 0;
      }
      if (Math.abs(this.crashRoll) < 0.015 && Math.abs(this.crashRollVel) < 0.08) {
        this.crashRoll = 0;
        this.crashRollVel = 0;
      }
    }

    // Lift chassis slightly when flipped/rolled so roof doesn't sink below road tarmac!
    const flipLift = (1 - Math.cos(this.crashRoll)) * 0.42 + (1 - Math.cos(this.crashPitch)) * 0.48;
    const targetY = groundY + this.airHeight + flipLift;
    this.vy = (targetY - prevY) / dt;
    this.y = targetY;

    // Sample exact track elevation at front axle (+1.25m) and rear axle (-1.25m) along car's heading
    // so the car pitch ALWAYS conforms 100% flush to steep climbs, drops, crests & dips!
    const frontProj = this.track.project(this.x + nFwdX * 1.25, this.z + nFwdZ * 1.25, this.trackHintIdx);
    const rearProj = this.track.project(this.x - nFwdX * 1.25, this.z - nFwdZ * 1.25, this.trackHintIdx);
    const exactPitch = Math.atan2(frontProj.elevationY - rearProj.elevationY, 2.5);
    const targetRoadRoll = this.trackProj.bank * headingAlongRoad;
    this.roadPitch = expDecay(this.roadPitch, exactPitch, 22, dt);
    this.roadRoll = expDecay(this.roadRoll, targetRoadRoll, 16, dt);

    // G-forces (smoothly filtered for HUD, body lean & Fujiwara water cup)
    const rawLongG = (vFwd - prevVFwd) / dt / 9.81;
    const rawLatG = ((vRight - prevVRight) / dt - vFwd * this.yawRate) / 9.81;
    this.prevLongG = this.longG;
    this.prevLatG = this.latG;
    this.longG = expDecay(this.longG, clamp(rawLongG, -2.0, 2.0), 12, dt);
    this.latG = expDecay(this.latG, clamp(rawLatG, -2.0, 2.0), 12, dt);

    // Realistic outward centrifugal body roll!
    // In Three.js (-Z forward, +X right, +Y up), +Z roll tilts roof LEFT (-X).
    // Turning RIGHT => latG > 0 => +dynRoll => car leans LEFT (outward)!
    // Turning LEFT  => latG < 0 => -dynRoll => car leans RIGHT (outward)!
    const targetDynPitch = clamp(this.longG * 0.042, -0.065, 0.045);
    const targetDynRoll = clamp(this.latG * tp.bodyRollScale, -0.18, 0.18);
    // Physical gutter dip tilt: left wheels dropping into left gutter tilts roof LEFT (+Z)!
    const leftIn = (this.wheels[0].inGutter ? 1 : 0) + (this.wheels[2].inGutter ? 1 : 0);
    const rightIn = (this.wheels[1].inGutter ? 1 : 0) + (this.wheels[3].inGutter ? 1 : 0);
    const targetGutterRoll = (leftIn - rightIn) * 0.055;

    this.dynPitch = expDecay(this.dynPitch, targetDynPitch, 9.5, dt);
    this.dynRoll = expDecay(this.dynRoll, targetDynRoll, 9.5, dt);
    this.gutterRoll = expDecay(this.gutterRoll, targetGutterRoll, 12, dt);

    this.pitch = this.roadPitch + this.dynPitch + this.crashPitch;
    this.roll = this.roadRoll + this.dynRoll + this.gutterRoll + this.crashRoll;
    [this.qx, this.qy, this.qz, this.qw] = eulerYXZToQuat(this.pitch, this.yaw, this.roll);

    // 8. 4A-GE Engine RPM & 5-Speed T50 Gearbox
    const newSpeed = Math.hypot(this.vx, this.vz);
    this.updateDrivetrain(dt, throttle, clutch, newSpeed, vFwd);

    // 9. Update 4 Wheels Telemetry, Suspension Visual Travel, Tire Smoke & Skid Marks
    const newBeta = newSpeed > 2.0 ? Math.atan2(vRight, Math.max(1.5, Math.abs(vFwd))) : 0;
    this.driftAngleDeg = newSpeed > 2.5 ? (newBeta * 180) / Math.PI : 0;
    this.updateWheelsTelemetry(dt, wheelSteerRad, vFwd, vRight, newSpeed, newBeta, throttle, brake, handbrake);
    this.syncWheelsWorldPose(dt);

    // 10. Fujiwara Water Cup Slosh Physics
    const jerkLat = (this.latG - this.prevLatG) / dt;
    const jerkLong = (this.longG - this.prevLongG) / dt;
    const accCupX =
      -this.latG * 15.0 - clamp(jerkLat * 0.16, -14, 14) - 28.0 * this.waterCup.tiltX - 5.0 * this.waterCup.velX;
    const accCupZ =
      -this.longG * 14.0 - clamp(jerkLong * 0.16, -14, 14) - 28.0 * this.waterCup.tiltZ - 5.0 * this.waterCup.velZ;
    this.waterCup.velX += accCupX * dt;
    this.waterCup.velZ += accCupZ * dt;
    this.waterCup.tiltX = clamp(this.waterCup.tiltX + this.waterCup.velX * dt, -1.4, 1.4);
    this.waterCup.tiltZ = clamp(this.waterCup.tiltZ + this.waterCup.velZ * dt, -1.4, 1.4);

    const sloshMag = Math.hypot(this.waterCup.tiltX, this.waterCup.tiltZ);
    if (sloshMag > 0.80 && this.waterCup.waterLevel > 0) {
      this.waterCup.spilling = true;
      this.waterCup.waterLevel = Math.max(0, this.waterCup.waterLevel - (sloshMag - 0.80) * 22.0 * dt);
    } else {
      this.waterCup.spilling = false;
    }

    // 11. Timing & Drift Scoring
    if (!this.runStarted && newSpeed > 2.5) {
      this.runStarted = true;
    }
    if (this.runStarted && !this.runFinished) {
      this.lapTime += dt;
      if (this.trackProj.s >= this.track.data.finishS) {
        this.runFinished = true;
        if (!this.practiceRun && (this.bestLapTime === null || this.lapTime < this.bestLapTime)) {
          this.bestLapTime = this.lapTime;
        }
        this.driftScore += Math.round(this.currentCombo * this.comboMultiplier);
        this.currentCombo = 0;
      }
    }

    const absDrift = Math.abs(this.driftAngleDeg);
    const speedKmh = newSpeed * 3.6;
    this.isDrifting = absDrift > 9.5 && speedKmh > 18.0;

    if (this.isDrifting) {
      this.comboTimer = 1.7;
      if (absDrift > this.maxDriftAngle) this.maxDriftAngle = absDrift;
      const angleFactor = Math.min(2.2, absDrift / 24.0);
      const speedFactor = Math.min(2.0, speedKmh / 62.0);
      const gutterBonus = this.isGutterHooked ? 1.85 : 1.0;
      this.currentCombo += 185.0 * angleFactor * speedFactor * gutterBonus * dt;
      this.comboMultiplier = Math.min(5.0, this.comboMultiplier + 0.18 * dt);
    } else if (this.currentCombo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.driftScore += Math.round(this.currentCombo * this.comboMultiplier);
        this.currentCombo = 0;
        this.comboMultiplier = 1.0;
      }
    }
  }

  private updateDrivetrain(dt: number, throttle: number, clutch: number, speed: number, vFwd: number) {
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);

    if (this.transmissionMode === 'auto' && this.gear >= 1 && this.shiftCooldown <= 0 && this.lastHandbrake < 0.2) {
      const ratio = this.spec.forwardGears[this.gear - 1] * this.spec.finalDrive;
      const wheelRpm = ((Math.max(0, vFwd) / 0.295) * 30 * ratio) / Math.PI;
      if (wheelRpm > this.engineSpec.redlineRpm * 0.94 && this.gear < this.spec.forwardGears.length) {
        this.gear++;
        this.shiftCooldown = 0.35;
      } else if (wheelRpm < this.engineSpec.redlineRpm * 0.38 && this.gear > 1) {
        this.gear--;
        this.shiftCooldown = 0.35;
        if (speed > 12) this.backfirePulse = 0.85;
      }
    } else if (this.transmissionMode === 'auto' && this.gear === -1 && vFwd > 0.2) {
      this.gear = 1;
    }

    const activeGearIdx = Math.max(0, Math.min(this.spec.forwardGears.length - 1, this.gear - 1));
    const ratio = (this.gear === -1 ? Math.abs(this.spec.reverseGear) : this.spec.forwardGears[activeGearIdx]) * this.spec.finalDrive;
    const driftRevBoost = this.isDrifting ? throttle * 950 : 0;
    const targetRpm =
      clutch > 0.5
        ? this.engineSpec.idleRpm + throttle * (this.engineSpec.redlineRpm - this.engineSpec.idleRpm)
        : clamp(
            this.engineSpec.idleRpm + ((Math.abs(vFwd) / 0.295) * 30 * ratio) / Math.PI + driftRevBoost,
            this.engineSpec.idleRpm,
            this.engineSpec.limiterRpm
          );
    this.rpm = expDecay(this.rpm, targetRpm, clutch > 0.5 ? 11 : 14, dt);
  }

  private updateWheelsTelemetry(
    dt: number,
    wheelSteerRad: number,
    vFwd: number,
    vRight: number,
    speed: number,
    beta: number,
    throttle: number,
    brake: number,
    handbrake: number
  ) {
    const mg = this.spec.mass * 9.81;
    // Dynamic 4-wheel weight transfer from real longitudinal & lateral G!
    const longShift = clamp(-this.longG * 0.26, -0.35, 0.35); // Braking (+longShift) loads front!
    const latShift = clamp(this.latG * 0.28, -0.38, 0.38);

    const frontTotal = mg * (0.51 + longShift);
    const rearTotal = mg * (0.49 - longShift);

    const loads = [
      Math.max(250, frontTotal * (0.5 - latShift)),
      Math.max(250, frontTotal * (0.5 + latShift)),
      Math.max(250, rearTotal * (0.5 - latShift)),
      Math.max(250, rearTotal * (0.5 + latShift)),
    ];

    const absDriftDeg = Math.abs((beta * 180) / Math.PI);

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.loadFz = loads[i];
      w.steerAngle = w.isFront ? wheelSteerRad : 0;

      // Realistic wheel spin (rear locks on handbrake, spins faster on throttle during drift!)
      let targetOmega = vFwd / 0.295;
      if (!w.isFront && handbrake > 0.2) {
        targetOmega = 0;
        w.slipRatio = -1.0 * handbrake;
      } else if (!w.isFront && throttle > 0.3 && (this.isDrifting || this.clutchKickBoost > 0.1)) {
        const spinMult = 1.0 + throttle * (0.28 + this.clutchKickBoost * 0.35);
        targetOmega = (vFwd / 0.295) * spinMult;
        w.slipRatio = spinMult - 1.0;
      } else if (brake > 0.2 && speed > 2) {
        w.slipRatio = -0.14 * brake;
      } else {
        w.slipRatio = throttle * 0.04;
      }

      w.omega = expDecay(w.omega, targetOmega, 18, dt);
      w.spinAngle += w.omega * dt;

      // Wheel slip angle & forces for HUD friction circles
      w.slipAngle = w.isFront ? beta - wheelSteerRad * 0.55 : beta;
      w.fy = -Math.sign(vRight || 1) * Math.min(w.loadFz * 1.05, Math.abs(this.latG) * w.loadFz);
      w.fx = this.longG * w.loadFz * (w.isFront ? (brake > 0 ? 0.65 : 0) : 0.5);

      // Tire smoke & persistent tarmac skid marks during boat-slides or handbrake!
      const rawSkid =
        speed > 4.0
          ? clamp(
              Math.max(0, (absDriftDeg - 8.5) / 22.0) * (w.isFront ? 0.45 : 1.0) +
                (!w.isFront ? handbrake * 0.85 : 0) +
                Math.max(0, Math.abs(w.slipRatio) - 0.18),
              0,
              1
            )
          : 0;
      w.skidIntensity = rawSkid;

      const heatRate = rawSkid * 11.0;
      const coolRate = (w.tireTemp - 48) * (0.05 + speed * 0.002);
      w.tireTemp = clamp(w.tireTemp + (heatRate - coolRate) * dt, 38, 125);

      // Visual suspension travel + physical 11cm gutter drop!
      const loadDelta = (w.loadFz - mg * 0.25) / 22000;
      w.compression = clamp(0.072 + loadDelta, 0.02, 0.16);
      this.wheelLocalY[i] = 0.295 + clamp(loadDelta * 0.6, -0.045, 0.045) - (w.inGutter ? 0.105 : 0);
    }
  }

  private syncWheelsWorldPose(_dt: number) {
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const alongFwd = -w.localZ;
      w.worldX = this.x + rightX * w.localX + fwdX * alongFwd;
      w.worldZ = this.z + rightZ * w.localX + fwdZ * alongFwd;
      w.worldY = this.y + this.wheelLocalY[i];
    }
  }

  /** Award bonus points (e.g. Near-Miss past NPC traffic in Night Traffic / Street Battle modes). */
  public addBonusPoints(pts: number) {
    this.driftScore += Math.round(pts);
  }

  /**
   * Apply a realistic speed-proportional car-to-car collision from Rival or NPC traffic,
   * clamped strictly inside track guardrails!
   * @param relImpactKmh Relative closing speed in km/h (50 km/h = bump; 120 km/h = flip; 200 km/h = mega-launch!)
   */
  public applyExternalCollision(
    pushX: number,
    pushZ: number,
    dvx: number,
    dvz: number,
    intensity: number,
    relImpactKmh = 60
  ) {
    this.x += pushX;
    this.z += pushZ;
    this.vx += dvx;
    this.vz += dvz;
    this.guardrailImpact = Math.max(this.guardrailImpact, clamp(intensity, 0.15, 1.0));
    // Re-clamp inside guardrails so car-to-car rubbing can never push player outside the fence!
    this.trackProj = this.track.project(this.x, this.z, this.trackHintIdx);
    this.trackHintIdx = this.trackProj.index;
    const nFwdX = -Math.sin(this.yaw);
    const nFwdZ = -Math.cos(this.yaw);
    const nRightX = Math.cos(this.yaw);
    const nRightZ = -Math.sin(this.yaw);
    const cosLat = Math.abs(nRightX * this.trackProj.rx + nRightZ * this.trackProj.rz);
    const sinLat = Math.abs(nFwdX * this.trackProj.rx + nFwdZ * this.trackProj.rz);
    const maxLat = Math.max(1.2, this.track.data.guardrailOffset - (cosLat * 0.86 + sinLat * 2.16) - 0.08);
    if (Math.abs(this.trackProj.lateralOffset) > maxLat) {
      const side = Math.sign(this.trackProj.lateralOffset);
      const excess = Math.abs(this.trackProj.lateralOffset) - maxLat;
      this.x -= this.trackProj.rx * side * excess;
      this.z -= this.trackProj.rz * side * excess;
    }
    this.y = this.trackProj.elevationY + this.airHeight;
    this.sparkPulse = Math.max(this.sparkPulse, clamp(relImpactKmh / 100, 0.25, 1.0));

    // Speed-proportional airborne launch on hard car-to-car smash!
    // < 65 km/h relative impact -> stays grounded (just shoves & jolts);
    // 100..220 km/h relative impact -> quadratic launch 0.6m .. 12m into the sky!
    if (relImpactKmh >= 65) {
      const u = clamp((relImpactKmh - 60) / 140, 0.06, 1.25);
      const u2 = u * u;
      this.crashSeverity = Math.max(this.crashSeverity, clamp(u, 0.2, 1.0));
      const launchVy = clamp(2.2 + u2 * 20.5, 2.4, 23.0);
      this.airVy = Math.max(this.airVy, launchVy);
      this.isAirborne = true;
      this.crashSettleTimer = 0;
      const pushSide = pushX * nRightX + pushZ * nRightZ >= 0 ? -1 : 1;
      this.crashRollVel += pushSide * (1.8 + u * 12.5);
      this.crashPitchVel += 1.5 + u * 10.0;
      this.yawRate += -pushSide * (1.4 + u * 8.5);
    } else if (relImpactKmh > 25) {
      const pushSide = pushX * nRightX + pushZ * nRightZ >= 0 ? -1 : 1;
      this.crashRollVel += pushSide * clamp((relImpactKmh - 25) * 0.025, 0.15, 0.9);
    }
    // Spill Fujiwara tofu water proportional to crash energy!
    this.waterCup.velX += (Math.random() > 0.5 ? 1 : -1) * clamp(relImpactKmh / 25, 1.0, 9.0);
    this.waterCup.waterLevel = Math.max(0, this.waterCup.waterLevel - clamp(relImpactKmh * 0.12, 2.0, 25.0));
  }

  public getTelemetry(): CarTelemetry {
    const speedMs = Math.hypot(this.vx, this.vz);
    const speedKmh = speedMs * 3.6;
    const progressPct = clamp(
      ((this.trackProj.s - this.track.data.startS) / (this.track.data.finishS - this.track.data.startS)) * 100,
      0,
      100
    );
    return {
      speedKmh,
      speedMs,
      rpm: this.rpm,
      redlineRpm: this.engineSpec.redlineRpm,
      gear: this.gear,
      throttle: this.prevThrottle,
      brake: this.lastBrake,
      handbrake: this.lastHandbrake,
      clutch: this.lastClutch,
      steerEffective: this.effectiveSteer,
      driftAngleDeg: this.driftAngleDeg,
      isDrifting: this.isDrifting,
      isGutterHooked: this.isGutterHooked,
      gutterWheelsCount: this.wheels.filter((w) => w.inGutter).length,
      latG: this.latG,
      longG: this.longG,
      pitchDeg: (this.pitch * 180) / Math.PI,
      rollDeg: (this.roll * 180) / Math.PI,
      yawRateDeg: (this.yawRate * 180) / Math.PI,
      section: this.trackProj.section,
      isHairpin: this.trackProj.isHairpin,
      progressPct,
      distanceS: this.trackProj.s,
      lapTime: this.lapTime,
      bestLapTime: this.bestLapTime,
      runFinished: this.runFinished,
      driftScore: this.driftScore,
      currentCombo: Math.round(this.currentCombo),
      comboMultiplier: this.comboMultiplier,
      maxDriftAngle: this.maxDriftAngle,
      overSpeedChime: speedKmh >= 105.0,
      backfirePulse: this.backfirePulse,
      guardrailImpact: this.guardrailImpact,
      wheels: this.wheels,
      waterCup: this.waterCup,
    };
  }
}
