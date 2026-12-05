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

/** Frame-rate independent exponential decay */
function expDecay(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

/** Frame-rate independent lerp factor */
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
  overSpeedChime: boolean;
  backfirePulse: number;
  guardrailImpact: number;
  wheels: WheelState[];
  waterCup: WaterCupState;
}

/**
 * Realistic AE86 Touge Drift Physics Engine (240 Hz):
 *
 * Combines clean straight-line stability with TRUE FR drifting dynamics:
 *  1. Real rotational yaw inertia — tail carries physical angular momentum you must catch!
 *  2. True FR throttle-oversteer — throttle deepens/widens drift angle; lifting settles the rear!
 *  3. Real trail-braking & weight transfer — braking while turning unloads rear & initiates drifts
 *     naturally without even touching handbrake!
 *  4. Counter-steer skill & real spinout risk — overcooking full throttle + turn-in past ~55°
 *     without counter-steering genuinely spins the tail out!
 *  5. Authentic Clutch Kick — releasing Shift at high RPM dumps a sharp torque spike to rear axle!
 *  6. Gutter Hook (水溝蓋跑法) + Fujiwara Water Cup + 4-wheel Pacejka friction-circle telemetry!
 *
 * Toggleable between:
 *  - `sim` ("PRO DRIFT SIM" — default): full realistic yaw inertia, throttle oversteer & counter-steer skill
 *  - `sat-assist` ("CASUAL DRIFTER"): forgiving drifter arcade model
 */
export class DriftCarPhysics {
  public readonly spec: CarSpec;
  public engineSpec: EngineSpec;
  public readonly track: TougeTrack;

  // Default to PRO DRIFT SIM for authentic real-racing-game control challenge!
  public assistMode: AssistMode = 'sim';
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
  public yawRate = 0;   // rad/s (true integrated rotational velocity!)
  public pitchRate = 0;
  public rollRate = 0;

  // Road pitch/bank alignment
  public roadPitch = 0;
  public roadRoll = 0;

  // Tire slip & drift state with inertia
  public tireFriction = 0;    // 0 = pure rolling grip, 1 = deep slide
  public driftIntensity = 0;
  public steerAngleRad = 0;   // Front wheel steering angle (rad, + right / - left)
  private prevClutch = 0;
  private clutchKickPulse = 0;

  // Core vehicle tuning (realistic Touge AE86 acceleration, 1.15G braking & Newtonian mu*g grip cap!)
  private readonly cfg = {
    acceleration: 10.4,            // m/s² (~1.05G launch, authentic tuned AE86)
    brakeDecel: 11.4,              // m/s² (~1.16G upgraded touge brakes — must brake early before hairpins!)
    minSpeedToTurn: 0.9,           // m/s
    wheelbase: 3.9,
    maxSteerAngle: 0.86,           // rad
    steerRate: 6.2,
    steerReturnRate: 9.5,
    steerSpeedDecay: 10.6,         // m/s
    rollingResistance: 0.16,
    airDrag: 0.0085,               // top speed ~126 km/h flat, ~140 km/h downhill
    sidewaysDragMultiplier: 0.14,
    driftActivationThreshold: 0.15,
    driftRecoveryThreshold: 0.08,
    minDriftSpeed: 5.0,
    exitDriftSpeed: 3.0,
    frictionBuildRate: 8.5,
    frictionRecoverRate: 5.0,
    driftTurnBoost: 2.35,
    normalGripStrength: 0.09,      // * 60 = 5.4 /s
    driftGripStrength: 0.029,      // * 60 = 1.74 /s
    handbrakeDeceleration: 8.2,    // m/s² (rear-only E-brake slows less than 4-wheel service brakes!)
    handbrakeFriction: 1.0,
    handbrakeFrictionRate: 16.0,
    // REAL NEWTONIAN TIRE FRICTION LIMITS (prevents godly 3G-5G high-speed cornering!):
    maxNormalLatAccel: 10.4,       // ~1.06 G max grip cornering (real Touge semi-slicks!)
    maxDriftLatAccel: 8.4,         // ~0.86 G max sliding lateral force (must slow down for tight hairpins!)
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

  // Accelerations (for weight transfer, pitch/roll & water cup)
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

  // Fixed 240Hz sub-stepping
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
    this.tireFriction = 0;
    this.driftIntensity = 0;
    this.isDrifting = false;
    this.steerAngleRad = 0;
    this.prevClutch = 0;
    this.clutchKickPulse = 0;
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
   * Single 240Hz physics sub-step.
   * In PRO DRIFT SIM (`assistMode === 'sim'`), true FR rotational inertia, throttle oversteer,
   * trail-braking weight transfer, clutch-kick shock, and counter-steer balancing are active!
   */
  public step(dt: number, rawInput: ControlInput) {
    const throttle = Math.max(0, Math.min(1, rawInput.throttle));
    const brake = Math.max(0, Math.min(1, rawInput.brake));
    const handbrake = Math.max(0, Math.min(1, rawInput.handbrake));
    const clutch = Math.max(0, Math.min(1, rawInput.clutch));
    const steerInput = Math.max(-1, Math.min(1, rawInput.steer));
    const cfg = this.cfg;
    const isProSim = this.assistMode === 'sim';

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const currentSpeed = Math.hypot(this.vx, this.vz);
    const vFwdBefore = this.vx * fwdX + this.vz * fwdZ;
    const vRightBefore = this.vx * rightX + this.vz * rightZ;

    // Body slip angle beta: + when velocity is to car's right (nose pointing LEFT -> Left drift!)
    const betaBefore = currentSpeed > 1.8 ? Math.atan2(vRightBefore, Math.max(1.2, Math.abs(vFwdBefore))) : 0;
    const absBetaBefore = Math.abs(betaBefore);

    // Exhaust backfire pop on high-RPM throttle lift
    if (this.prevThrottle > 0.72 && throttle < 0.15 && this.rpm > this.engineSpec.redlineRpm * 0.68) {
      this.backfirePulse = 1.0;
    }
    this.prevThrottle = throttle;

    // Detect authentic Clutch Kick release (releasing Shift while revving on throttle!)
    if (this.prevClutch > 0.5 && clutch <= 0.5 && throttle > 0.35 && this.rpm > this.engineSpec.redlineRpm * 0.52) {
      this.clutchKickPulse = 1.0;
    }
    this.prevClutch = clutch;
    this.clutchKickPulse = Math.max(0, this.clutchKickPulse - dt * 2.8);

    // =========================================================================
    // 1. DYNAMIC WEIGHT TRANSFER FACTOR (TRAIL BRAKING & LIFT-OFF OVERSTEER!)
    // Braking shifts weight FORWARD onto front tires -> sharper front bite + lighter rear!
    // =========================================================================
    const frontLoadBias = Math.max(-0.35, Math.min(0.45, -this.longG * 0.38)); // + under braking, - under accel
    const trailBraking = brake > 0.15 && Math.abs(steerInput) > 0.15 && currentSpeed > 7.0;

    // =========================================================================
    // 2. TIRE FRICTION INERTIA & REALISTIC DRIFT INITIATION
    // Drift can be initiated by:
    //  - Handbrake (Space)
    //  - Trail Braking (S + Turn -> weight shifts off rear!)
    //  - Clutch Kick (Rev with Shift, then dump clutch!)
    //  - High-throttle Power-Over in lower gears while turning hard!
    // =========================================================================
    const handbrakeActive = handbrake > 0.2 && currentSpeed > 0.5;
    let targetFriction = 0;

    if (handbrakeActive) {
      targetFriction = cfg.handbrakeFriction;
      this.tireFriction = expDecay(this.tireFriction, targetFriction, cfg.handbrakeFrictionRate, dt);
    } else if (this.clutchKickPulse > 0.15 && currentSpeed > cfg.minDriftSpeed) {
      targetFriction = Math.max(0.78, Math.sin(absBetaBefore));
      this.tireFriction = expDecay(this.tireFriction, targetFriction, 14.0, dt);
    } else if (currentSpeed > 0.5) {
      let slipAngle = absBetaBefore;
      if (slipAngle > Math.PI * 0.5) slipAngle = Math.PI - slipAngle;
      targetFriction = Math.sin(slipAngle);

      // Trail braking unloads rear tires -> naturally builds rear slip without needing handbrake!
      if (isProSim && trailBraking) {
        targetFriction = Math.max(targetFriction, 0.26 + brake * 0.28);
      }
      // Power-oversteer: full throttle in 1st–3rd gear while already turning builds rear wheelspin!
      const lowGearPower = this.gear >= 1 && this.gear <= 3 ? 1.15 - (this.gear - 1) * 0.22 : 0.45;
      if (isProSim && throttle > 0.65 && Math.abs(steerInput) > 0.35 && currentSpeed > 8.0) {
        const powerSlip = throttle * lowGearPower * (0.14 + Math.min(0.45, absBetaBefore * 0.8));
        targetFriction = Math.max(targetFriction, powerSlip);
      }

      if (targetFriction > this.tireFriction) {
        this.tireFriction = expDecay(this.tireFriction, targetFriction, cfg.frictionBuildRate, dt);
      } else {
        // Off-throttle recovers rear grip faster; full throttle keeps rear tires spinning!
        const recRate = isProSim ? cfg.frictionRecoverRate * (1.25 - throttle * 0.58) : cfg.frictionRecoverRate;
        this.tireFriction = expDecay(this.tireFriction, targetFriction, recRate, dt);
      }
    } else {
      this.tireFriction = expDecay(this.tireFriction, 0, cfg.frictionRecoverRate, dt);
    }
    this.tireFriction = Math.max(0, Math.min(1, this.tireFriction));

    // Drift state machine with hysteresis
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
    // 3. STEERING + REALISTIC ROTATIONAL YAW INERTIA & THROTTLE OVERSTEER!
    // =========================================================================
    const speedFactor =
      1 / (1 + (currentSpeed * currentSpeed) / (cfg.steerSpeedDecay * cfg.steerSpeedDecay));
    // Trail braking loads front tires -> sharper front bite (+25% turn-in)!
    const frontBiteBonus = isProSim ? 1 + Math.max(0, frontLoadBias) * 0.45 : 1.0;
    const maxSteer = Math.min(cfg.maxSteerAngle, cfg.maxSteerAngle * speedFactor * frontBiteBonus);

    // Subtle natural pneumatic-trail self-aligning feel when hands are off wheel during a drift
    // (small ~22% feedback, NOT autopilot — you STILL must actively counter-steer to catch big slides!)
    const subtleSat =
      isProSim && Math.abs(steerInput) < 0.05 && this.isDrifting && absBetaBefore > 0.18
        ? Math.max(-0.45, Math.min(0.45, betaBefore * 0.24))
        : 0;

    const targetSteer = steerInput * maxSteer + subtleSat;
    const sRate = Math.abs(steerInput) > 0.05 ? cfg.steerRate : cfg.steerReturnRate;
    this.steerAngleRad = expDecay(this.steerAngleRad, targetSteer, sRate, dt);

    this.steerInputFiltered = maxSteer > 1e-4 ? Math.max(-1, Math.min(1, this.steerAngleRad / maxSteer)) : 0;
    this.effectiveSteer = Math.max(-1, Math.min(1, this.steerAngleRad / this.spec.maxSteerRad));

    // Compute desired yaw rate from front steering + REAL FR OVERSTEER DYNAMICS!
    if (Math.abs(vFwdBefore) > cfg.minSpeedToTurn) {
      const driftBoost = this.isDrifting ? cfg.driftTurnBoost : 1.0;
      let steerYawTarget = -((vFwdBefore / cfg.wheelbase) * Math.tan(this.steerAngleRad) * driftBoost);
      // In PRO DRIFT SIM, front tires saturate at physical grip (~1.1G) at high speed —
      // you cannot magically snap the nose at 3 rad/s when going 120 km/h!
      if (isProSim && currentSpeed > 14.0) {
        const highSpeedYawCap = (this.isDrifting ? 22.0 : 14.5) / currentSpeed;
        steerYawTarget = Math.max(-highSpeedYawCap, Math.min(highSpeedYawCap, steerYawTarget));
      }

      if (isProSim) {
        // --- PRO DRIFT SIM: TRUE ROTATIONAL INERTIA + FR THROTTLE OVERSTEER + COUNTER-STEER! ---
        let oversteerYawAccel = 0;

        // A. FR Throttle Oversteer (Throttle is your second steering wheel!):
        //    Pressing throttle while sliding pushes the tail WIDER (same yaw sign as betaBefore:
        //    Left drift has betaBefore > 0 -> oversteer pushes +yawRate further left!).
        //    Counter-steering RIGHT (+steer) opposes +yawRate to catch & hold the exact drift angle!
        if (this.isDrifting && absBetaBefore > 0.09) {
          const slideSign = Math.sign(betaBefore); // +1 during Left drift, -1 during Right drift
          const gearPower = this.gear >= 1 && this.gear <= 3 ? 1.15 - (this.gear - 1) * 0.22 : 0.45;
          // Power oversteer grows with throttle & drift angle; lifting off throttle kills it!
          const powerOver =
            slideSign *
            throttle *
            gearPower *
            Math.min(1.5, absBetaBefore / 0.42) *
            6.8;
          // Clutch kick dumps a sharp instantaneous tail-whip impulse!
          const kickImpulse = slideSign * this.clutchKickPulse * 6.5;

          // Natural rear restoring moment when OFF throttle (lifting off settles & straightens the car!)
          const offThrottleRestore =
            -slideSign * (1.0 - throttle) * Math.min(1.0, absBetaBefore / 0.4) * 3.4;

          // Real spinout instability past ~48° (0.84 rad) if driver fails to counter-steer or lift!
          const spinInstability =
            absBetaBefore > 0.82 && throttle > 0.25
              ? slideSign * (absBetaBefore - 0.82) * (5.5 + throttle * 5.0)
              : 0;

          oversteerYawAccel = powerOver + kickImpulse + offThrottleRestore + spinInstability;
        }

        // B. Trail-braking weight-transfer yaw kick (braking while turning rotates rear cleanly!)
        if (trailBraking) {
          oversteerYawAccel += -Math.sign(steerInput) * brake * Math.abs(steerInput) * 3.2;
        }

        // C. Real Rotational Inertia Integration:
        //    - In normal straight/grip driving: crisp 11.5/s tracking -> rock-solid arrow-straight!
        //    - During a drift: slower 4.8/s rotational inertia -> you FEEL the heavy tail swinging
        //      and MUST time your counter-steer & throttle modulation to hold a clean arc!
        const yawResponseRate = this.isDrifting ? 4.8 : 11.5;
        const steerTorqueAccel = (steerYawTarget - this.yawRate) * yawResponseRate;

        // Extra counter-steer bite: actively steering opposite to the slide gives crisp catching authority
        const isCounterSteering = this.isDrifting && steerInput * betaBefore > 0.08;
        const counterSteerBonus = isCounterSteering
          ? -Math.sign(betaBefore) * Math.abs(steerInput) * 3.8
          : 0;

        this.yawRate += (steerTorqueAccel + oversteerYawAccel + counterSteerBonus) * dt;
        // Physical clamp (prevents numerical infinity on wild spinouts)
        this.yawRate = Math.max(-5.8, Math.min(5.8, this.yawRate));
      } else {
        // --- CASUAL DRIFTER MODE (original forgiving drifter/Car.js instant yaw) ---
        this.yawRate = steerYawTarget;
      }

      this.yaw += this.yawRate * dt;
    } else {
      this.yawRate = expDecay(this.yawRate, 0, 14.0, dt);
    }

    // Recalculate facing vectors AFTER yaw integration
    const newFwdX = -Math.sin(this.yaw);
    const newFwdZ = -Math.cos(this.yaw);
    const newRightX = Math.cos(this.yaw);
    const newRightZ = -Math.sin(this.yaw);

    // =========================================================================
    // 4. ACCELERATION ALONG NOSE + DOWNHILL GRADE + BRAKING
    // =========================================================================
    const powerScale = this.engineSpec.id === 'group-a-20v' ? 1.26 : 1.0;
    // Slight wheelspin thrust loss at extreme slip angles (>50° spinout) so spinning actually costs speed!
    const spinTractionLoss = isProSim && absBetaBefore > 0.85 ? Math.max(0.35, 1 - (absBetaBefore - 0.85) * 0.9) : 1.0;
    const effectiveAccel = cfg.acceleration * powerScale * spinTractionLoss * (clutch > 0.5 ? 0.12 : 1.0);

    if (throttle > 0.02) {
      this.vx += newFwdX * effectiveAccel * throttle * dt;
      this.vz += newFwdZ * effectiveAccel * throttle * dt;
    }

    if (brake > 0.02) {
      const vFwdNow = this.vx * newFwdX + this.vz * newFwdZ;
      if (vFwdNow > 0.35) {
        const decel = Math.min(cfg.brakeDecel * brake * dt, vFwdNow);
        this.vx -= newFwdX * decel;
        this.vz -= newFwdZ * decel;
      } else {
        this.vx -= newFwdX * (cfg.acceleration * 0.45) * brake * dt;
        this.vz -= newFwdZ * (cfg.acceleration * 0.45) * brake * dt;
      }
    }

    // Real Mt. Akina downhill slope pull
    this.trackProj = this.track.project(this.x, this.z, this.trackHintIdx);
    this.trackHintIdx = this.trackProj.index;
    if (currentSpeed > 0.8 || throttle > 0.05) {
      const slopePull = -this.trackProj.grade * 2.4;
      this.vx += this.trackProj.fx * slopePull * dt;
      this.vz += this.trackProj.fz * slopePull * dt;
    }

    // =========================================================================
    // 5. DYNAMIC LATERAL GRIP (MODULATED BY THROTTLE, BRAKE, SURFACE & GUTTER!)
    // - Off-throttle in drift -> tires bite harder (grip ~2.4/s), helping settle/exit!
    // - Full throttle in drift -> rear wheels spin (grip drops to ~1.3/s), letting tail sweep wide!
    // - Dusty outer shoulder -> lower grip!
    // - Active Hairpin Gutter Hook -> extra centripetal grip pulling tightly around apex!
    // =========================================================================
    const speedAfterAccel = Math.hypot(this.vx, this.vz);
    if (speedAfterAccel > 0.15 && !handbrakeActive) {
      const lateralSpeed = this.vx * newRightX + this.vz * newRightZ;

      const onShoulder = Math.abs(this.trackProj.lateralOffset) > this.track.data.roadHalfWidth + 0.25 && !this.isGutterHooked;
      const surfaceGripMult = onShoulder ? 0.68 : 1.0;
      const gutterGripBonus = this.isGutterHooked ? 1.35 : 0.0;

      let baseGrip = this.isDrifting ? cfg.driftGripStrength : cfg.normalGripStrength;
      if (isProSim) {
        if (this.isDrifting) {
          // Throttle modulates rear lateral grip: full throttle = slipperier/wider; lift-off = grips up!
          baseGrip = cfg.driftGripStrength * (1.28 - throttle * 0.48);
        } else if (trailBraking) {
          // Weight shifted off rear under trail braking -> rear steps out smoothly!
          baseGrip *= 0.62;
        }
      }

      const gripRate = baseGrip * 60 * surfaceGripMult + gutterGripBonus;
      const gripFactor = lerpFactor(gripRate, dt);
      let lateralReduction = lateralSpeed * gripFactor;

      // =======================================================================
      // NEWTONIAN TIRE FRICTION LIMIT (F_lat <= mu * m * g)!
      // This is the #1 difference between real racing sims and arcade "godly" grip:
      // Tires cannot magically generate 3G-5G at 120 km/h! Entering a 20m hairpin
      // too fast will wash wide into the outer wall — you MUST brake first!
      // =======================================================================
      if (isProSim) {
        let maxLatAccel = this.isDrifting
          ? cfg.maxDriftLatAccel * (1.08 - throttle * 0.18) // ~0.76G full throttle .. ~0.92G coasting
          : cfg.maxNormalLatAccel;                          // ~1.06G peak grip
        if (trailBraking) maxLatAccel *= 0.86; // Kamm friction circle: braking uses longitudinal grip!
        maxLatAccel *= surfaceGripMult;
        if (this.isGutterHooked) maxLatAccel += 2.6; // Gutter Hook adds real ~0.26G sidewall support!

        const maxDeltaV = maxLatAccel * dt;
        lateralReduction =
          Math.sign(lateralReduction) * Math.min(Math.abs(lateralReduction), maxDeltaV);
      }

      this.vx -= newRightX * lateralReduction;
      this.vz -= newRightZ * lateralReduction;
    }

    // =========================================================================
    // 6. DRAG, SIDEWAYS TIRE SCRUB & HANDBRAKE DECELERATION
    // =========================================================================
    const speedForDrag = Math.hypot(this.vx, this.vz);
    if (speedForDrag > 0.05) {
      const nx = this.vx / speedForDrag;
      const ny = this.vz / speedForDrag;
      const rollingForce = cfg.rollingResistance;
      const airDragForce = cfg.airDrag * speedForDrag * speedForDrag;
      // Deeper drift angles scrub more speed (realistic lateral tire friction!)
      const angleScrub = isProSim && this.isDrifting ? Math.sin(absBetaBefore) * speedForDrag * 0.16 : 0;
      let totalDrag: number;
      if (handbrakeActive) {
        totalDrag = rollingForce + airDragForce + cfg.handbrakeDeceleration * handbrake;
      } else {
        const dragMult = 1 + this.tireFriction * cfg.sidewaysDragMultiplier;
        totalDrag = (rollingForce + airDragForce) * dragMult + angleScrub;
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
        this.vx *= 0.94;
        this.vz *= 0.94;
        this.yawRate *= 0.45;

        // Smooth wall glance-off along track tangent so you never get wedged at 1 km/h
        const trackYaw = -Math.atan2(postProj.fx, -postProj.fz);
        let yawDiff = trackYaw - this.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        this.yaw += yawDiff * Math.min(0.32, 7.0 * dt);

        if (vn > 1.5) {
          this.guardrailImpact = Math.min(1.0, vn / 12.0);
          if (vn > 4.5) {
            this.isDrifting = false;
            this.tireFriction *= 0.45;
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

    const carAlignDot = finalFwdX * postProj.fx + finalFwdZ * postProj.fz;
    const carCrossDot = finalRightX * postProj.fx + finalRightZ * postProj.fz;
    const targetRoadPitch = postProj.grade * carAlignDot - Math.sin(postProj.bank) * (-carCrossDot);
    const targetRoadRoll = -Math.sin(postProj.bank) * carAlignDot - postProj.grade * carCrossDot;
    this.roadPitch = expDecay(this.roadPitch, targetRoadPitch, 18, dt);
    this.roadRoll = expDecay(this.roadRoll, targetRoadRoll, 18, dt);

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

    // Instantaneous G-forces for weight transfer, pitch/roll & Fujiwara water cup
    const rawLongG = ((vFwdAfter - this.prevVFwd) / dt) / GRAVITY;
    const rawLatG = ((vRightAfter - this.prevVRight) / dt - vFwdAfter * this.yawRate) / GRAVITY;
    this.prevVFwd = vFwdAfter;
    this.prevVRight = vRightAfter;

    this.prevLongG = this.longG;
    this.prevLatG = this.latG;
    this.longG = expDecay(this.longG, Math.max(-2.2, Math.min(2.2, rawLongG)), 14, dt);
    this.latG = expDecay(this.latG, Math.max(-2.4, Math.min(2.4, rawLatG)), 14, dt);

    // Dynamic chassis pitch & roll
    const targetPitch = Math.max(-0.07, Math.min(0.07, this.longG * 0.036));
    const targetRoll = Math.max(-0.10, Math.min(0.10, -this.latG * 0.048));
    this.pitch = expDecay(this.pitch, targetPitch, 10, dt);
    this.roll = expDecay(this.roll, targetRoll, 10, dt);

    // Dynamic 4-wheel vertical loads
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

    // Visual front wheel steering angle (shows subtle natural counter-steer visually during drifts!)
    const visualSteer = Math.max(-0.74, Math.min(0.74, this.steerAngleRad));
    this.wheels[0].steerAngle = visualSteer;
    this.wheels[1].steerAngle = visualSteer;
    this.wheels[2].steerAngle = 0;
    this.wheels[3].steerAngle = 0;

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

      const alongFwd = -w.localZ;
      const gutterDroop = surf.inGutter ? -0.024 : 0;
      const targetComp = Math.max(
        0.01,
        Math.min(this.spec.suspMaxTravel, 0.072 - this.pitch * alongFwd + this.roll * w.localX + gutterDroop)
      );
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
          const pullAccel = (hookMag / this.spec.mass) * 0.45;
          this.vx += surf.gutterWallForceDirX * pullAccel * dt;
          this.vz += surf.gutterWallForceDirZ * pullAccel * dt;
        }
      }

      const baseOmega = vFwdAfter / tireSpec.radius;
      if (!w.isFront && handbrakeActive) {
        w.omega = expDecay(w.omega, 0, 28, dt);
      } else if (!w.isFront && this.isDrifting && throttle > 0.25) {
        w.omega = baseOmega * (1 + 0.35 * throttle);
      } else {
        w.omega = baseOmega;
      }
      w.spinAngle += w.omega * dt;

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

      const isRear = !w.isFront;
      const skid =
        finalSpeed > 3.5
          ? Math.min(
              1,
              (this.isDrifting ? this.driftIntensity * (isRear ? 1.15 : 0.45) : 0) +
                (handbrakeActive && isRear ? 0.85 : 0) +
                (this.clutchKickPulse > 0.2 && isRear ? 0.65 : 0)
            )
          : 0;
      w.skidIntensity = skid;
      const heatRate = skid * 12.5;
      const coolRate = (w.tireTemp - 48) * (0.06 + finalSpeed * 0.002);
      w.tireTemp = Math.max(38, Math.min(125, w.tireTemp + (heatRate - coolRate) * dt));
    }

    this.isGutterHooked = gutterWheelsCount > 0 && totalGutterForce > 400;

    // =========================================================================
    // 9. AUTHENTIC 4A-GE ENGINE RPM & 5-SPEED GEARBOX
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
      targetRpm = this.engineSpec.idleRpm + throttle * (this.engineSpec.redlineRpm - this.engineSpec.idleRpm);
    } else if (this.isDrifting && throttle > 0.2) {
      targetRpm = Math.min(this.engineSpec.redlineRpm * 0.98, targetRpm * (1 + 0.18 * throttle));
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
    // 10. FUJIWARA PAPER CUP WATER PHYSICS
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
