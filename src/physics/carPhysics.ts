import { computeCombinedTireForces } from './pacejka';
import { TougeTrack } from './track';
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

const GRAVITY = 9.81;

/** Frame-rate independent exponential decay (from drifter/src/utils/physics.js) */
function expDecay(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

/** Frame-rate independent lerp factor (from drifter/src/utils/physics.js) */
function lerpFactor(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

export interface CarTelemetry {
  speedKmh: number;
  speedMs: number;
  rpm: number;
  redlineRpm: number;
  gear: number; // -1 = R, 0 = N, 1..5
  throttle: number;
  brake: number;
  handbrake: number;
  clutch: number;
  steerEffective: number; // -1..1
  driftAngleDeg: number;
  isDrifting: boolean;
  isGutterHooked: boolean;
  gutterWheelsCount: number;
  latG: number;
  longG: number;
  pitchDeg: number;
  rollDeg: number;
  yawRateDeg: number;
  section: string;
  isHairpin: boolean;
  progressPct: number;
  distanceS: number;
  lapTime: number;
  bestLapTime: number | null;
  runFinished: boolean;
  driftScore: number;
  currentCombo: number;
  comboMultiplier: number;
  maxDriftAngle: number;
  overSpeedChime: boolean; // Iconic AE86 105 km/h warning chime!
  backfirePulse: number;   // >0 when exhaust pops on high-RPM lift/downshift
  guardrailImpact: number; // >0 on guardrail contact (for sound/sparks)
  wheels: WheelState[];
  waterCup: WaterCupState;
}

/**
 * AE86 Touge Drift Physics Engine — powered by the proven `/Users/louisng/drifter`
 * bicycle-steering + tire-friction-inertia + hysteresis drift state machine + velocity-to-facing
 * grip alignment architecture, upgraded to full 3D Mt. Akina downhill elevation, dynamic 4-wheel
 * weight transfer, Pacejka telemetry readouts, 4A-GE engine/gearbox, and Gutter Hook physics!
 */
export class DriftCarPhysics {
  public readonly spec: CarSpec;
  public engineSpec: EngineSpec;
  public readonly track: TougeTrack;

  // Settings
  public assistMode: AssistMode = 'sat-assist';
  public transmissionMode: TransmissionMode = 'auto';

  // World rigid-body state (Three.js Y-up: forward = -Z when yaw = 0)
  public x = 0;
  public y = 0;
  public z = 0;
  public vx = 0;
  public vy = 0;
  public vz = 0;

  public yaw = 0;       // rad, CCW from above (+ turns left)
  public pitch = 0;     // rad, + nose up, - nose dive
  public roll = 0;      // rad, + lean right, - lean left
  public yawRate = 0;   // rad/s
  public pitchRate = 0;
  public rollRate = 0;

  // Collision angular velocity (from drifter/Car.js)
  private collisionAngularVel = 0;

  // Road pitch/bank alignment for visual chassis orientation
  public roadPitch = 0;
  public roadRoll = 0;

  // Core Drifter Engine state (1:1 faithful to /Users/louisng/drifter/src/entities/Car.js)
  public tireFriction = 0;    // 0 = rolling, 1 = full slide (with inertia!)
  public driftIntensity = 0;  // 0..1 for VFX & audio
  public steerAngleRad = 0;   // Bicycle model front steering angle (rad, + right / - left)

  // Tuned faithfully to /Users/louisng/drifter/src/entities/Car.js:
  // - Realistic high-speed understeer in normal grip mode (NOT godly on rails — you MUST drift hairpins!)
  // - Juicy, generous sideways slide in drift mode (low driftGripStrength + 2.75x driftTurnBoost!)
  private readonly drifterCfg = {
    scale: 0.105,
    acceleration: 11.2,           // m/s² punchy AE86 touge pull
    brakeDecel: 17.5,             // m/s² crisp touge service brakes
    minSpeedToTurn: 1.0,          // m/s
    wheelbase: 4.15,              // matches drifter 40px*0.105 => realistic non-drift turning (not godly!)
    maxSteerAngle: 0.88,          // rad (exact drifter ~0.9 rad)
    steerRate: 7.5,               // smooth crisp response
    steerReturnRate: 12.0,        // clean return to center -> goes dead-straight on release
    steerSpeedDecay: 10.2,        // m/s (exact drifter quadratic decay => high-speed understeer!)
    rollingResistance: 0.15,      // m/s²
    airDrag: 0.0092,              // top speed ~124 km/h flat, ~135 km/h downhill
    sidewaysDragMultiplier: 0.08, // preserves thrilling sideways drift momentum
    driftActivationThreshold: 0.16, // initiates smoothly on handbrake OR aggressive turn-in
    driftRecoveryThreshold: 0.08,   // hysteresis keeps drift alive across left->right transitions
    minDriftSpeed: 5.0,           // m/s (~18 km/h)
    exitDriftSpeed: 3.0,          // m/s (~11 km/h)
    frictionBuildRate: 8.0,       // fast slide build-up
    frictionRecoverRate: 5.5,     // slower grip recovery so slides stay juicy & chainable!
    driftTurnBoost: 2.75,         // strong reward for drifting: unlocks hairpin rotation!
    normalGripStrength: 0.085,    // * 60 = 5.1 /s (natural slight slip when pushing hard)
    driftGripStrength: 0.028,     // * 60 = 1.68 /s (true drifter 0.03 deep sideways slide!)
    handbrakeDeceleration: 10.5,  // m/s² (exact drifter 100 * 0.105)
    handbrakeFriction: 1.0,
    handbrakeFrictionRate: 16.0,
  };

  // Drivetrain state
  public rpm = 1000;
  public gear = 1; // -1 = R, 0 = N, 1..5
  public shiftCooldown = 0;
  public prevThrottle = 0;
  public backfirePulse = 0;
  public guardrailImpact = 0;

  // Normalized steering telemetry (-1..1)
  public steerInputFiltered = 0;
  public effectiveSteer = 0;

  // Filtered accelerations (for telemetry, weight transfer & water cup)
  public latG = 0;
  public longG = 0;
  private prevLatG = 0;
  private prevLongG = 0;
  private prevVFwd = 0;
  private prevVRight = 0;

  // Wheels [FL, FR, RL, RR]
  public wheels: WheelState[];

  // Track projection cache
  public trackProj: TrackProjection;
  private trackHintIdx = 0;

  // Water cup physics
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

  // Fixed sub-stepping accumulator (240 Hz!)
  private accumulator = 0;
  public static readonly FIXED_DT = 1 / 240;

  constructor(track: TougeTrack, spec: CarSpec = AE86_SPEC, engineId: EngineSpecId = 'stock-4age') {
    this.track = track;
    this.spec = spec;
    this.engineSpec = ENGINE_SPECS[engineId];
    this.wheels = this.createInitialWheels();
    this.trackProj = track.sampleAtS(track.data.startS);
    this.resetToStart();
  }

  public setEngineSpec(id: EngineSpecId) {
    this.engineSpec = ENGINE_SPECS[id];
    this.rpm = Math.max(this.engineSpec.idleRpm, Math.min(this.engineSpec.limiterRpm, this.rpm));
  }

  private createInitialWheels(): WheelState[] {
    const defs: { id: WheelId; isFront: boolean; isRight: boolean; lx: number; lz: number }[] = [
      { id: 'FL', isFront: true, isRight: false, lx: -this.spec.halfTrack, lz: -this.spec.frontAxleZ },
      { id: 'FR', isFront: true, isRight: true, lx: this.spec.halfTrack, lz: -this.spec.frontAxleZ },
      { id: 'RL', isFront: false, isRight: false, lx: -this.spec.halfTrack, lz: this.spec.rearAxleZ },
      { id: 'RR', isFront: false, isRight: true, lx: this.spec.halfTrack, lz: this.spec.rearAxleZ },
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
      loadFz: (this.spec.mass * GRAVITY) / 4,
      slipRatio: 0,
      slipAngle: 0,
      fx: 0,
      fy: 0,
      sat: 0,
      muEffective: 1.0,
      inGutter: false,
      gutterForce: 0,
      surface: 'asphalt',
      tireTemp: 60,
      skidIntensity: 0,
      worldX: 0,
      worldY: 0,
      worldZ: 0,
    }));
  }

  public resetToStart() {
    this.resetAtS(this.track.data.startS);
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
    this.y = p.elevationY + this.spec.cgHeight;
    this.z = p.centerZ;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = -Math.atan2(p.fx, -p.fz);
    this.pitch = 0;
    this.roll = 0;
    this.yawRate = 0;
    this.pitchRate = 0;
    this.rollRate = 0;
    this.collisionAngularVel = 0;
    this.tireFriction = 0;
    this.driftIntensity = 0;
    this.isDrifting = false;
    this.steerAngleRad = 0;
    this.rpm = this.engineSpec.idleRpm;
    this.gear = 1;
    this.shiftCooldown = 0;
    this.steerInputFiltered = 0;
    this.effectiveSteer = 0;
    this.latG = 0;
    this.longG = 0;
    this.prevLatG = 0;
    this.prevLongG = 0;
    this.prevVFwd = 0;
    this.prevVRight = 0;
    this.backfirePulse = 0;
    this.guardrailImpact = 0;
    this.trackProj = p;
    this.trackHintIdx = p.index;
    this.wheels.forEach((w) => {
      w.omega = 0;
      w.steerAngle = 0;
      w.compression = 0.072;
      w.compressionVel = 0;
      w.loadFz = (this.spec.mass * GRAVITY) / 4;
      w.slipRatio = 0;
      w.slipAngle = 0;
      w.fx = 0;
      w.fy = 0;
      w.sat = 0;
      w.inGutter = false;
      w.gutterForce = 0;
      w.skidIntensity = 0;
    });
    this.updateWheelWorldPositions();
  }

  public shiftUp() {
    if (this.gear < this.spec.forwardGears.length) {
      this.gear = this.gear === -1 ? 1 : this.gear + 1;
      this.shiftCooldown = 0.14;
    }
  }

  public shiftDown() {
    if (this.gear > 1) {
      this.gear--;
      this.shiftCooldown = 0.14;
      if (this.rpm > this.engineSpec.redlineRpm * 0.62) {
        this.backfirePulse = 1.0;
      }
    } else if (this.gear === 1 && Math.hypot(this.vx, this.vz) < 2.5) {
      this.gear = -1;
      this.shiftCooldown = 0.2;
    }
  }

  public update(frameDt: number, input: ControlInput) {
    const clampedDt = Math.min(0.05, Math.max(0, frameDt));
    this.accumulator += clampedDt;
    const h = DriftCarPhysics.FIXED_DT;

    this.backfirePulse = Math.max(0, this.backfirePulse - clampedDt * 4.5);
    this.guardrailImpact = Math.max(0, this.guardrailImpact - clampedDt * 5.0);

    while (this.accumulator >= h) {
      this.step(h, input);
      this.accumulator -= h;
    }
  }

  private getGearRatio(g: number): number {
    if (g === -1) return this.spec.reverseGear;
    if (g === 0) return 0;
    return this.spec.forwardGears[g - 1] ?? 1.0;
  }

  private updateWheelWorldPositions() {
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    for (const w of this.wheels) {
      const alongFwd = -w.localZ;
      w.worldX = this.x + rightX * w.localX + fwdX * alongFwd;
      w.worldZ = this.z + rightZ * w.localX + fwdZ * alongFwd;
      w.worldY = this.y - this.spec.cgHeight + this.spec.frontTire.radius;
    }
  }

  /**
   * Single 240Hz sub-step powered by `/Users/louisng/drifter` Car.js core drift dynamics
   * + 3D Akina elevation/gutter hook + live 4-wheel Pacejka telemetry & suspension!
   */
  public step(dt: number, rawInput: ControlInput) {
    const throttle = Math.max(0, Math.min(1, rawInput.throttle));
    const brake = Math.max(0, Math.min(1, rawInput.brake));
    const handbrake = Math.max(0, Math.min(1, rawInput.handbrake));
    const clutch = Math.max(0, Math.min(1, rawInput.clutch));
    const steerInput = Math.max(-1, Math.min(1, rawInput.steer));
    const cfg = this.drifterCfg;

    // Facing unit vectors before steering (Three.js: forward = -Z when yaw = 0)
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const currentSpeed = Math.hypot(this.vx, this.vz);
    const vFwdBefore = this.vx * fwdX + this.vz * fwdZ;
    const vRightBefore = this.vx * rightX + this.vz * rightZ;

    // Exhaust backfire pop on high-RPM throttle lift
    if (this.prevThrottle > 0.72 && throttle < 0.15 && this.rpm > this.engineSpec.redlineRpm * 0.68) {
      this.backfirePulse = 1.0;
    }
    this.prevThrottle = throttle;

    // =========================================================================
    // 1. HANDBRAKE & TIRE FRICTION INERTIA (EXACT /Users/louisng/drifter/Car.js)
    // =========================================================================
    const handbrakeActive = handbrake > 0.2 && currentSpeed > 0.5;
    let targetFriction = 0;

    if (handbrakeActive) {
      targetFriction = cfg.handbrakeFriction;
      this.tireFriction = expDecay(this.tireFriction, targetFriction, cfg.handbrakeFrictionRate, dt);
    } else if (clutch > 0.5 && throttle > 0.4 && currentSpeed > cfg.minDriftSpeed) {
      // Clutch kick: kicks rear tires loose smoothly into drift state!
      targetFriction = 0.72;
      this.tireFriction = expDecay(this.tireFriction, targetFriction, 10.0, dt);
    } else if (currentSpeed > 0.5) {
      // Angle between velocity vector and nose facing vector
      const slipAngleRad = Math.atan2(vRightBefore, vFwdBefore);
      let absAngle = Math.abs(slipAngleRad);
      if (absAngle > Math.PI * 0.5) absAngle = Math.PI - absAngle;
      targetFriction = Math.sin(absAngle);

      if (targetFriction > this.tireFriction) {
        this.tireFriction = expDecay(this.tireFriction, targetFriction, cfg.frictionBuildRate, dt);
      } else {
        this.tireFriction = expDecay(this.tireFriction, targetFriction, cfg.frictionRecoverRate, dt);
      }
    } else {
      this.tireFriction = expDecay(this.tireFriction, 0, cfg.frictionRecoverRate, dt);
    }
    this.tireFriction = Math.max(0, Math.min(1, this.tireFriction));

    // =========================================================================
    // 2. DRIFT STATE MACHINE WITH HYSTERESIS (EXACT drifter/Car.js)
    // =========================================================================
    if (!this.isDrifting) {
      if (this.tireFriction > cfg.driftActivationThreshold && currentSpeed > cfg.minDriftSpeed) {
        this.isDrifting = true;
      }
    } else {
      if (this.tireFriction < cfg.driftRecoveryThreshold || currentSpeed < cfg.exitDriftSpeed) {
        this.isDrifting = false;
      }
    }
    this.driftIntensity = this.isDrifting ? this.tireFriction : 0;

    // =========================================================================
    // 3. FRONT-WHEEL BICYCLE STEERING (EXACT drifter/Car.js!)
    // - Quadratic speed decay keeps high-speed driving calm & accurate
    // - Fast clean return to 0 on release -> ZERO oscillation, goes dead straight!
    // - 2.3x driftTurnBoost during drifts -> whip & carve tight hairpins effortlessly!
    // =========================================================================
    const speedFactor =
      1 / (1 + (currentSpeed * currentSpeed) / (cfg.steerSpeedDecay * cfg.steerSpeedDecay));
    const maxSteer = cfg.maxSteerAngle * speedFactor;
    const targetSteer = steerInput * maxSteer;
    const rate = Math.abs(steerInput) > 0.05 ? cfg.steerRate : cfg.steerReturnRate;
    this.steerAngleRad = expDecay(this.steerAngleRad, targetSteer, rate, dt);

    this.steerInputFiltered = maxSteer > 1e-4 ? Math.max(-1, Math.min(1, this.steerAngleRad / maxSteer)) : 0;
    this.effectiveSteer = Math.max(-1, Math.min(1, this.steerAngleRad / this.spec.maxSteerRad));

    // Bicycle model yaw rate: omega = (forwardSpeed / wheelbase) * tan(steerAngle) * driftBoost
    // Sign in Three.js: +steerAngle (right) decreases yaw (-yawRate), -steerAngle (left) increases yaw (+yawRate)
    let steerYawRate = 0;
    if (Math.abs(vFwdBefore) > cfg.minSpeedToTurn) {
      const driftBoost = this.isDrifting ? cfg.driftTurnBoost : 1.0;
      steerYawRate = -((vFwdBefore / cfg.wheelbase) * Math.tan(this.steerAngleRad) * driftBoost);
      this.yaw += steerYawRate * dt;
    }

    // Apply collision angular velocity with smooth damping
    if (Math.abs(this.collisionAngularVel) > 0.001) {
      this.yaw += this.collisionAngularVel * dt;
      const angDamp = currentSpeed > cfg.minDriftSpeed ? 3.5 : 7.0;
      this.collisionAngularVel *= Math.exp(-angDamp * dt);
    }
    this.yawRate = steerYawRate + this.collisionAngularVel;

    // Recalculate facing vectors AFTER steering (CRITICAL — exact drifter/Car.js order!)
    const newFwdX = -Math.sin(this.yaw);
    const newFwdZ = -Math.cos(this.yaw);
    const newRightX = Math.cos(this.yaw);
    const newRightZ = -Math.sin(this.yaw);

    // =========================================================================
    // 4. ACCELERATION ALONG NOSE + DOWNHILL GRADE + BRAKING
    // =========================================================================
    // Engine power multiplier: Group A 11,000 RPM engine pulls ~26% harder!
    const powerScale = this.engineSpec.id === 'group-a-20v' ? 1.26 : 1.0;
    const effectiveAccel = cfg.acceleration * powerScale * (clutch > 0.5 ? 0.15 : 1.0);

    if (throttle > 0.02) {
      this.vx += newFwdX * effectiveAccel * throttle * dt;
      this.vz += newFwdZ * effectiveAccel * throttle * dt;
    }

    if (brake > 0.02) {
      const vFwdNow = this.vx * newFwdX + this.vz * newFwdZ;
      if (vFwdNow > 0.35) {
        // Service brakes slow cleanly along current travel direction
        const decel = Math.min(cfg.brakeDecel * brake * dt, vFwdNow);
        this.vx -= newFwdX * decel;
        this.vz -= newFwdZ * decel;
      } else {
        // Reverse when stopped
        this.vx -= newFwdX * (cfg.acceleration * 0.45) * brake * dt;
        this.vz -= newFwdZ * (cfg.acceleration * 0.45) * brake * dt;
      }
    }

    // Subtle realistic downhill Mt. Akina slope pull (when rolling/accelerating)
    this.trackProj = this.track.project(this.x, this.z, this.trackHintIdx);
    this.trackHintIdx = this.trackProj.index;
    if (currentSpeed > 0.8 || throttle > 0.05) {
      const slopePull = -this.trackProj.grade * 2.1; // ~0.14 m/s² on 6.5% downhill
      this.vx += this.trackProj.fx * slopePull * dt;
      this.vz += this.trackProj.fz * slopePull * dt;
    }

    // =========================================================================
    // 5. GRIP: VELOCITY ALIGNMENT TO FACING DIRECTION (EXACT drifter/Car.js!)
    // Normal: fast alignment (6.0/s) -> crisp, tight turning
    // Drift: smooth slow alignment (1.8/s) -> silky slide that carves into nose direction!
    // Handbrake: NO grip alignment -> rear tires locked, instant clean initiation!
    // =========================================================================
    const speedAfterAccel = Math.hypot(this.vx, this.vz);
    if (speedAfterAccel > 0.15 && !handbrakeActive) {
      const lateralSpeed = this.vx * newRightX + this.vz * newRightZ;
      // Slightly firmer grip when hooked in an active Akina drainage gutter!
      const gutterGripBonus = this.isGutterHooked ? 1.15 : 0.0;
      const gripRate =
        (this.isDrifting ? cfg.driftGripStrength : cfg.normalGripStrength) * 60 + gutterGripBonus;
      const gripFactor = lerpFactor(gripRate, dt);
      const lateralReduction = lateralSpeed * gripFactor;
      this.vx -= newRightX * lateralReduction;
      this.vz -= newRightZ * lateralReduction;
    }

    // =========================================================================
    // 6. DRAG & HANDBRAKE DECELERATION (EXACT drifter/Car.js)
    // =========================================================================
    const speedForDrag = Math.hypot(this.vx, this.vz);
    if (speedForDrag > 0.05) {
      const nx = this.vx / speedForDrag;
      const ny = this.vz / speedForDrag;
      const rollingForce = cfg.rollingResistance;
      const airDragForce = cfg.airDrag * speedForDrag * speedForDrag;
      let totalDrag: number;
      if (handbrakeActive) {
        totalDrag = rollingForce + airDragForce + cfg.handbrakeDeceleration * handbrake;
      } else {
        const dragMult = 1 + this.tireFriction * cfg.sidewaysDragMultiplier;
        totalDrag = (rollingForce + airDragForce) * dragMult;
      }
      const totalDecel = Math.min(totalDrag * dt, speedForDrag);
      this.vx -= nx * totalDecel;
      this.vz -= ny * totalDecel;
    } else if (throttle < 0.05 && brake < 0.05) {
      this.vx = 0;
      this.vz = 0;
    }

    // =========================================================================
    // 7. INTEGRATE WORLD POSITION + GUARDRAIL GLANCE-OFF COLLISION
    // =========================================================================
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    const postProj = this.track.project(this.x, this.z, this.trackHintIdx);
    this.trackProj = postProj;
    this.trackHintIdx = postProj.index;

    const maxLat = this.track.data.guardrailOffset - 0.9;
    if (Math.abs(postProj.lateralOffset) > maxLat) {
      const side = Math.sign(postProj.lateralOffset);
      const excess = Math.abs(postProj.lateralOffset) - maxLat;
      this.x -= postProj.rx * side * excess;
      this.z -= postProj.rz * side * excess;

      const vn = (this.vx * postProj.rx + this.vz * postProj.rz) * side;
      if (vn > 0) {
        const restitution = 0.22;
        this.vx -= postProj.rx * side * vn * (1 + restitution);
        this.vz -= postProj.rz * side * vn * (1 + restitution);
        this.vx *= 0.96;
        this.vz *= 0.96;

        // Smooth wall glance-off: align nose gently along track tangent so you never get wedged
        const trackYaw = -Math.atan2(postProj.fx, -postProj.fz);
        let yawDiff = trackYaw - this.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        this.yaw += yawDiff * Math.min(0.32, 7.0 * dt);

        if (vn > 1.5) {
          this.guardrailImpact = Math.min(1.0, vn / 12.0);
          if (vn > 5.0) {
            this.isDrifting = false;
            this.tireFriction *= 0.5;
            this.currentCombo = 0;
            this.comboMultiplier = 1.0;
          }
        }
      }
    }

    // =========================================================================
    // 8. 3D ELEVATION, ROAD PITCH/BANK, GUTTER HOOK & 4-WHEEL TELEMETRY
    // =========================================================================
    const finalFwdX = -Math.sin(this.yaw);
    const finalFwdZ = -Math.cos(this.yaw);
    const finalRightX = Math.cos(this.yaw);
    const finalRightZ = -Math.sin(this.yaw);

    const vFwdAfter = this.vx * finalFwdX + this.vz * finalFwdZ;
    const vRightAfter = this.vx * finalRightX + this.vz * finalRightZ;
    const finalSpeed = Math.hypot(this.vx, this.vz);

    // Track elevation & banking smoothly
    const carAlignDot = finalFwdX * postProj.fx + finalFwdZ * postProj.fz;
    const carCrossDot = finalRightX * postProj.fx + finalRightZ * postProj.fz;
    const targetRoadPitch = postProj.grade * carAlignDot - Math.sin(postProj.bank) * (-carCrossDot);
    const targetRoadRoll = -Math.sin(postProj.bank) * carAlignDot - postProj.grade * carCrossDot;
    this.roadPitch = expDecay(this.roadPitch, targetRoadPitch, 18, dt);
    this.roadRoll = expDecay(this.roadRoll, targetRoadRoll, 18, dt);

    // Query road & drainage gutter height at all 4 wheels
    const surfaces = this.wheels.map((w) => {
      const alongFwd = -w.localZ;
      w.worldX = this.x + finalRightX * w.localX + finalFwdX * alongFwd;
      w.worldZ = this.z + finalRightZ * w.localX + finalFwdZ * alongFwd;
      return this.track.queryWheelSurface(w.worldX, w.worldZ, this.trackHintIdx);
    });

    const avgGroundY =
      (surfaces[0].groundY + surfaces[1].groundY + surfaces[2].groundY + surfaces[3].groundY) * 0.25;
    const targetY = avgGroundY + this.spec.cgHeight;
    const vertAccel = (targetY - this.y) * 160.0 - this.vy * 22.0;
    this.vy += vertAccel * dt;
    this.y += this.vy * dt;
    if (this.y < avgGroundY + 0.3) {
      this.y = avgGroundY + 0.3;
      if (this.vy < 0) this.vy = 0;
    }

    // Instantaneous G-forces in car frame (for weight transfer, pitch/roll & Fujiwara water cup)
    // Centripetal acceleration = vFwd * (-yawRate) along +right, plus dvRight/dt
    const rawLongG = ((vFwdAfter - this.prevVFwd) / dt) / GRAVITY;
    const rawLatG = ((vRightAfter - this.prevVRight) / dt - vFwdAfter * this.yawRate) / GRAVITY;
    this.prevVFwd = vFwdAfter;
    this.prevVRight = vRightAfter;

    this.prevLongG = this.longG;
    this.prevLatG = this.latG;
    this.longG = expDecay(this.longG, Math.max(-2.2, Math.min(2.2, rawLongG)), 14, dt);
    this.latG = expDecay(this.latG, Math.max(-2.4, Math.min(2.4, rawLatG)), 14, dt);

    // Visual chassis pitch (brake dive / accel squat) & roll (body lean in corners)
    const targetPitch = Math.max(-0.065, Math.min(0.065, this.longG * 0.032));
    const targetRoll = Math.max(-0.095, Math.min(0.095, -this.latG * 0.045));
    this.pitch = expDecay(this.pitch, targetPitch, 11, dt);
    this.roll = expDecay(this.roll, targetRoll, 11, dt);

    // Dynamic 4-wheel vertical loads (weight transfer!)
    const totalWeight = this.spec.mass * GRAVITY;
    const frontStaticShare = this.spec.rearAxleZ / this.spec.wheelbase;
    const rearStaticShare = 1 - frontStaticShare;
    const longTransfer = (this.spec.mass * (this.longG * GRAVITY) * this.spec.cgHeight) / this.spec.wheelbase;
    const latTransfer = (-this.spec.mass * (this.latG * GRAVITY) * this.spec.cgHeight) / (2 * this.spec.halfTrack);
    const fzTargets = [
      frontStaticShare * totalWeight * 0.5 - longTransfer * 0.5 - latTransfer * 0.53,
      frontStaticShare * totalWeight * 0.5 - longTransfer * 0.5 + latTransfer * 0.53,
      rearStaticShare * totalWeight * 0.5 + longTransfer * 0.5 - latTransfer * 0.47,
      rearStaticShare * totalWeight * 0.5 + longTransfer * 0.5 + latTransfer * 0.47,
    ];

    // Visual front wheel steering angle (clamped nicely for visual realism)
    const visualSteer = Math.max(-0.72, Math.min(0.72, this.steerAngleRad));
    this.wheels[0].steerAngle = visualSteer;
    this.wheels[1].steerAngle = visualSteer;
    this.wheels[2].steerAngle = 0;
    this.wheels[3].steerAngle = 0;

    // Gutter Hook Physics (水溝蓋跑法) + per-wheel Pacejka telemetry & smoke/skid signals
    let gutterWheelsCount = 0;
    let totalGutterForce = 0;
    const beta = finalSpeed > 2.0 ? Math.atan2(vRightAfter, Math.max(1.2, Math.abs(vFwdAfter))) : 0;
    this.driftAngleDeg = finalSpeed > 2.5 ? (beta * 180) / Math.PI : 0;

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const surf = surfaces[i];
      const tireSpec = w.isFront ? this.spec.frontTire : this.spec.rearTire;

      w.loadFz = Math.max(420, fzTargets[i]);
      w.surface = surf.surface;
      w.inGutter = surf.inGutter;
      w.worldY = surf.groundY + tireSpec.radius;

      // Suspension visual compression
      const alongFwd = -w.localZ;
      const gutterDroop = surf.inGutter ? -0.024 : 0;
      const targetComp = Math.max(0.01, Math.min(this.spec.suspMaxTravel, 0.072 - this.pitch * alongFwd + this.roll * w.localX + gutterDroop));
      w.compressionVel = (targetComp - w.compression) / dt;
      w.compression = targetComp;

      // Gutter Hook sidewall centripetal force!
      w.gutterForce = 0;
      if (surf.inGutter && finalSpeed > 4.0) {
        gutterWheelsCount++;
        const corneringIntoGutter =
          (surf.gutterSide === -1 && postProj.kappa < -0.008) ||
          (surf.gutterSide === 1 && postProj.kappa > 0.008);
        if (corneringIntoGutter && surf.gutterPenetration > 0.05) {
          const hookMag = Math.min(w.loadFz * 1.15, w.loadFz * 0.78 * surf.gutterPenetration + finalSpeed * 45);
          w.gutterForce = hookMag;
          totalGutterForce += hookMag;
          // Apply real inward centripetal pull toward the hairpin apex!
          const pullAccel = (hookMag / this.spec.mass) * 0.45;
          this.vx += surf.gutterWallForceDirX * pullAccel * dt;
          this.vz += surf.gutterWallForceDirZ * pullAccel * dt;
        }
      }

      // Wheel angular spin (locks under handbrake, spins faster on rear drift throttle)
      const baseOmega = vFwdAfter / tireSpec.radius;
      if (!w.isFront && handbrakeActive) {
        w.omega = expDecay(w.omega, 0, 28, dt);
      } else if (!w.isFront && this.isDrifting && throttle > 0.3) {
        w.omega = baseOmega * (1 + 0.25 * throttle);
      } else {
        w.omega = baseOmega;
      }
      w.spinAngle += w.omega * dt;

      // Compute authentic Pacejka combined-slip telemetry for HUD friction circles & tire heat!
      const vWheelFwd = vFwdAfter + this.yawRate * w.localX;
      const vWheelRight = vRightAfter + this.yawRate * w.localZ;
      const cosD = Math.cos(w.steerAngle);
      const sinD = Math.sin(w.steerAngle);
      const vLong = vWheelFwd * cosD + vWheelRight * sinD;
      const vLat = -vWheelFwd * sinD + vWheelRight * cosD;
      w.slipAngle = finalSpeed > 1.2 ? Math.atan2(vLat, Math.max(1.5, Math.abs(vLong))) : 0;
      w.slipRatio = finalSpeed > 1.0 ? (w.omega * tireSpec.radius - vLong) / Math.max(2.0, Math.abs(vLong)) : 0;

      const pRes = computeCombinedTireForces(w.loadFz, w.slipRatio, w.slipAngle, surf.mu, w.tireTemp, tireSpec);
      w.fx = pRes.fx;
      w.fy = pRes.fy;
      w.sat = pRes.sat;
      w.muEffective = pRes.muEff;

      // Tire heat & drift smoke/skid intensity driven directly by drifter's driftIntensity + handbrake!
      const isRear = !w.isFront;
      const skid =
        finalSpeed > 3.5
          ? Math.min(
              1,
              (this.isDrifting ? this.driftIntensity * (isRear ? 1.1 : 0.45) : 0) +
                (handbrakeActive && isRear ? 0.85 : 0)
            )
          : 0;
      w.skidIntensity = skid;
      const heatRate = skid * 12.0;
      const coolRate = (w.tireTemp - 48) * (0.06 + finalSpeed * 0.002);
      w.tireTemp = Math.max(38, Math.min(125, w.tireTemp + (heatRate - coolRate) * dt));
    }

    this.isGutterHooked = gutterWheelsCount > 0 && totalGutterForce > 400;

    // =========================================================================
    // 9. AUTHENTIC 4A-GE ENGINE RPM & 5-SPEED GEARBOX (FOR AUDIO & TACHOMETER!)
    // =========================================================================
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    const absSpeed = Math.abs(vFwdAfter);

    if (this.transmissionMode === 'auto' && this.shiftCooldown <= 0) {
      if (vFwdAfter < -0.4 && brake > 0.2 && throttle < 0.05) {
        this.gear = -1;
      } else if (this.gear === -1 && throttle > 0.1) {
        this.gear = 1;
        this.shiftCooldown = 0.2;
      } else if (this.gear >= 1) {
        const upRpm = this.isDrifting ? this.engineSpec.redlineRpm * 0.98 : this.engineSpec.redlineRpm * 0.92;
        const downRpm = this.engineSpec.redlineRpm * 0.44;
        if (this.rpm > upRpm && this.gear < this.spec.forwardGears.length) {
          this.gear++;
          this.shiftCooldown = 0.22;
        } else if (this.rpm < downRpm && this.gear > 1) {
          this.gear--;
          this.shiftCooldown = 0.22;
          if (absSpeed > 12 && brake > 0.2) this.backfirePulse = 0.9;
        }
      }
    }

    const ratio = Math.abs(this.getGearRatio(this.gear)) * this.spec.finalDrive;
    const wheelRpm = (absSpeed / this.spec.rearTire.radius) * (30 / Math.PI);
    let targetRpm = Math.max(this.engineSpec.idleRpm, wheelRpm * ratio);
    if (clutch > 0.5) {
      // Clutch kick spikes engine RPM toward redline!
      targetRpm = this.engineSpec.idleRpm + throttle * (this.engineSpec.redlineRpm - this.engineSpec.idleRpm);
    } else if (this.isDrifting && throttle > 0.2) {
      // Slight wheelspin RPM flare while drifting on throttle
      targetRpm = Math.min(this.engineSpec.redlineRpm * 0.98, targetRpm * (1 + 0.14 * throttle));
    } else if (absSpeed < 2.0 && throttle > 0.05) {
      targetRpm = Math.max(targetRpm, this.engineSpec.idleRpm + throttle * 2400);
    }
    this.rpm = expDecay(
      this.rpm,
      Math.min(this.engineSpec.limiterRpm, targetRpm),
      clutch > 0.5 ? 14 : 9,
      dt
    );

    // =========================================================================
    // 10. FUJIWARA PAPER CUP WATER PHYSICS (2D Damped Slosh Pendulum)
    // =========================================================================
    const jerkLat = (this.latG - this.prevLatG) / dt;
    const jerkLong = (this.longG - this.prevLongG) / dt;
    const accCupX = -this.latG * 16.0 - Math.max(-16, Math.min(16, jerkLat * 0.18)) - 28.0 * this.waterCup.tiltX - 4.8 * this.waterCup.velX;
    const accCupZ = -this.longG * 15.0 - Math.max(-16, Math.min(16, jerkLong * 0.18)) - 28.0 * this.waterCup.tiltZ - 4.8 * this.waterCup.velZ;
    this.waterCup.velX += accCupX * dt;
    this.waterCup.velZ += accCupZ * dt;
    this.waterCup.tiltX = Math.max(-1.4, Math.min(1.4, this.waterCup.tiltX + this.waterCup.velX * dt));
    this.waterCup.tiltZ = Math.max(-1.4, Math.min(1.4, this.waterCup.tiltZ + this.waterCup.velZ * dt));

    const sloshMag = Math.hypot(this.waterCup.tiltX, this.waterCup.tiltZ);
    if (sloshMag > 0.78 && this.waterCup.waterLevel > 0) {
      this.waterCup.spilling = true;
      this.waterCup.waterLevel = Math.max(0, this.waterCup.waterLevel - (sloshMag - 0.78) * 24.0 * dt);
    } else {
      this.waterCup.spilling = false;
    }

    // =========================================================================
    // 11. TIMING & DRIFT SCORING
    // =========================================================================
    if (!this.runStarted && finalSpeed > 2.0) {
      this.runStarted = true;
    }
    if (this.runStarted && !this.runFinished) {
      this.lapTime += dt;
      if (this.trackProj.s >= this.track.data.finishS) {
        this.runFinished = true;
        if (this.bestLapTime === null || this.lapTime < this.bestLapTime) {
          this.bestLapTime = this.lapTime;
        }
        this.driftScore += Math.round(this.currentCombo * this.comboMultiplier);
        this.currentCombo = 0;
      }
    }

    const absDrift = Math.abs(this.driftAngleDeg);
    const speedKmh = finalSpeed * 3.6;
    if (this.isDrifting && absDrift > 8.0 && speedKmh > 18.0) {
      this.comboTimer = 1.65;
      if (absDrift > this.maxDriftAngle) this.maxDriftAngle = absDrift;
      const angleFactor = Math.min(2.2, absDrift / 25.0);
      const speedFactor = Math.min(2.0, speedKmh / 65.0);
      const gutterBonus = this.isGutterHooked ? 1.85 : 1.0;
      this.currentCombo += 180.0 * angleFactor * speedFactor * gutterBonus * dt;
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

  public getTelemetry(): CarTelemetry {
    const speedMs = Math.hypot(this.vx, this.vz);
    const speedKmh = speedMs * 3.6;
    const progressPct = Math.max(
      0,
      Math.min(100, ((this.trackProj.s - this.track.data.startS) / (this.track.data.finishS - this.track.data.startS)) * 100)
    );
    return {
      speedKmh,
      speedMs,
      rpm: this.rpm,
      redlineRpm: this.engineSpec.redlineRpm,
      gear: this.gear,
      throttle: this.prevThrottle,
      brake: 0,
      handbrake: 0,
      clutch: 0,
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
