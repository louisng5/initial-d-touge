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
const AIR_DENSITY = 1.225;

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
  public roll = 0;      // rad, + lean left, - lean right
  public yawRate = 0;   // rad/s
  public pitchRate = 0;
  public rollRate = 0;

  // Road pitch/bank alignment for visual chassis orientation
  public roadPitch = 0;
  public roadRoll = 0;

  // Drivetrain state
  public rpm = 1000;
  public gear = 1; // -1 = R, 0 = N, 1..5
  public shiftCooldown = 0;
  private reverseHoldTimer = 0;
  public prevThrottle = 0;
  public backfirePulse = 0;
  public guardrailImpact = 0;

  // Effective filtered steering (-1..1)
  public steerInputFiltered = 0;
  public effectiveSteer = 0;

  // Filtered accelerations (for telemetry & water cup)
  public latG = 0;
  public longG = 0;
  private prevLatG = 0;
  private prevLongG = 0;

  // Wheels [FL, FR, RL, RR]
  public wheels: WheelState[];
  // Transient slip angle memory (tire relaxation length)
  private slipAngleState: number[] = [0, 0, 0, 0];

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
      compression: 0.055,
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
      tireTemp: 62,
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
    this.y = p.elevationY + 0.48;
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
    this.rpm = this.engineSpec.idleRpm;
    this.gear = 1;
    this.shiftCooldown = 0;
    this.steerInputFiltered = 0;
    this.effectiveSteer = 0;
    this.latG = 0;
    this.longG = 0;
    this.backfirePulse = 0;
    this.guardrailImpact = 0;
    this.slipAngleState = [0, 0, 0, 0];
    this.trackProj = p;
    this.trackHintIdx = p.index;
    this.wheels.forEach((w) => {
      w.omega = 0;
      w.compression = 0.055;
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
        this.backfirePulse = 1.0; // Exhaust pop on heel-toe downshift!
      }
    } else if (this.gear === 1 && Math.hypot(this.vx, this.vz) < 2.5) {
      this.gear = -1;
      this.shiftCooldown = 0.2;
    }
  }

  /**
   * Advance physics by variable frame delta using fixed 240Hz sub-steps.
   */
  public update(frameDt: number, input: ControlInput) {
    const clampedDt = Math.min(0.05, Math.max(0, frameDt));
    this.accumulator += clampedDt;
    const h = DriftCarPhysics.FIXED_DT;

    // Decay transient visual/audio pulses
    this.backfirePulse = Math.max(0, this.backfirePulse - clampedDt * 4.5);
    this.guardrailImpact = Math.max(0, this.guardrailImpact - clampedDt * 5.0);

    while (this.accumulator >= h) {
      this.step(h, input);
      this.accumulator -= h;
    }
  }

  private sampleEngineTorque(rpm: number): number {
    const curve = this.engineSpec.torqueCurve;
    if (rpm <= curve[0][0]) return curve[0][1];
    const last = curve.length - 1;
    if (rpm >= curve[last][0]) return curve[last][1];
    for (let i = 0; i < last; i++) {
      const [r0, t0] = curve[i];
      const [r1, t1] = curve[i + 1];
      if (rpm >= r0 && rpm <= r1) {
        const u = (rpm - r0) / (r1 - r0);
        return t0 + (t1 - t0) * u;
      }
    }
    return 0;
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
      // localZ is negative for front, positive for rear; forward is -Z
      const alongFwd = -w.localZ;
      w.worldX = this.x + rightX * w.localX + fwdX * alongFwd;
      w.worldZ = this.z + rightZ * w.localX + fwdZ * alongFwd;
      w.worldY = this.y - this.spec.cgHeight + this.spec.frontTire.radius;
    }
  }

  /**
   * Single 240Hz sub-step of full 4-wheel Pacejka + suspension + weight-transfer + LSD + gutter physics.
   */
  public step(dt: number, rawInput: ControlInput) {
    const throttle = Math.max(0, Math.min(1, rawInput.throttle));
    const brake = Math.max(0, Math.min(1, rawInput.brake));
    const handbrake = Math.max(0, Math.min(1, rawInput.handbrake));
    const manualClutch = Math.max(0, Math.min(1, rawInput.clutch));
    const rawSteer = Math.max(-1, Math.min(1, rawInput.steer));

    // Car local horizontal basis in world space
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    // Car velocity in car local frame (vFwd > 0 moving forward, vRight > 0 sliding right)
    const vFwd = this.vx * fwdX + this.vz * fwdZ;
    const vRight = this.vx * rightX + this.vz * rightZ;
    const speed = Math.hypot(vFwd, vRight);

    // Exhaust backfire pop on abrupt throttle lift at high RPM!
    if (this.prevThrottle > 0.72 && throttle < 0.15 && this.rpm > this.engineSpec.redlineRpm * 0.68) {
      this.backfirePulse = 1.0;
    }
    this.prevThrottle = throttle;

    // =========================================================================
    // 1. STEERING + SELF-ALIGNING TORQUE (SAT) DRIFT ASSIST
    // - Smooth progressive keyboard rack (never twitchy)
    // - Clean prompt return to 0 on release (tracks dead-straight effortlessly!)
    // - During drifts, SAT stabilizes the slide WITHOUT overriding the driver's turn direction!
    // =========================================================================
    if (Math.abs(rawSteer) > 0.05) {
      const turningOpposite = rawSteer * this.steerInputFiltered < -0.02;
      const turnSpeed = turningOpposite ? 3.8 : 2.3;
      const diff = rawSteer - this.steerInputFiltered;
      const maxStep = turnSpeed * dt;
      this.steerInputFiltered += Math.max(-maxStep, Math.min(maxStep, diff));
    } else {
      // Smoothly return steering rack to dead-center (~0.24s from full lock)
      const returnSpeed = 4.2;
      const maxStep = returnSpeed * dt;
      if (Math.abs(this.steerInputFiltered) <= maxStep) {
        this.steerInputFiltered = 0;
      } else {
        this.steerInputFiltered -= Math.sign(this.steerInputFiltered) * maxStep;
      }
    }

    const steerShaped =
      Math.sign(this.steerInputFiltered) * Math.pow(Math.abs(this.steerInputFiltered), 1.28);

    // Vehicle body slip angle (beta): positive when velocity is to car's right (nose pointing LEFT)
    const beta = speed > 2.2 ? Math.atan2(vRight, Math.max(1.5, Math.abs(vFwd))) : 0;
    this.driftAngleDeg = speed > 3.0 ? (beta * 180) / Math.PI : 0;

    let steerNorm = steerShaped;
    if (this.assistMode === 'sat-assist' && vFwd > 2.5) {
      const absBeta = Math.abs(beta);

      // PEAK-GRIP SLIP-LIMITED STEERING (eliminates 43° front-tire scrub understeer!):
      // At speed, a real tire delivers MAXIMUM cornering force at ~10°–14° slip angle relative
      // to the car's velocity vector (beta). Exceeding that just scrubs grip and plows straight!
      // Therefore:
      //  - Optimal peak front slip angle tapers smoothly from full lock (45°) at low speed
      //    to ~13°–17° at 60–110 km/h (right on the Pacejka lateral grip peak!).
      //  - During a drift, the wheel angle naturally orbits around `beta` (velocity vector):
      //      * Holding TURN direction adds optimal peak front slip INTO the turn -> car carves tightly!
      //      * Releasing keys aligns front wheels toward `beta` -> smooth straight recovery!
      //      * Holding COUNTER-STEER widens/exits the drift cleanly!
      const optimalSlipRad =
        (13.5 + 31.5 / (1.0 + (speed / 12.5) * (speed / 12.5))) * (Math.PI / 180);

      // Base SAT alignment toward velocity direction beta (active once sliding > 5°)
      const satRamp = Math.max(0, Math.min(1, (absBeta - 0.08) / 0.14));
      const handbrakeSuppression = 1.0 - handbrake * 0.65;
      const holdingTurnDir = steerShaped * beta < -0.05;

      // When holding turn direction at moderate drift (<30°), keep full peak-grip front bite INTO the turn;
      // above 30° smoothly blend toward velocity alignment so drift glides at 25°–42° without spinning!
      const highAngleRamp = Math.max(0, Math.min(1, (absBeta - 0.44) / 0.26));
      const baseAlignAngle = beta * (holdingTurnDir ? 0.48 + 0.50 * highAngleRamp : 0.90) + this.yawRate * 0.09;

      // Driver steering commands optimal peak-grip front slip angle around the alignment baseline
      const driverSlipAngle = steerShaped * optimalSlipRad * (holdingTurnDir ? 1.0 - 0.55 * highAngleRamp : 1.0);
      const targetWheelAngle = driverSlipAngle + baseAlignAngle * satRamp * handbrakeSuppression;

      steerNorm = Math.max(-1, Math.min(1, targetWheelAngle / this.spec.maxSteerRad));
    } else if (this.assistMode === 'sim') {
      const satReturn =
        Math.abs(rawSteer) < 0.05 && vFwd > 4.0 && Math.abs(beta) > 0.16
          ? (beta * 0.38) / this.spec.maxSteerRad
          : 0;
      steerNorm = Math.max(-1, Math.min(1, steerShaped + satReturn));
    }
    this.effectiveSteer = steerNorm;

    // Ackermann steering geometry for FL and FR wheels
    const centerSteer = steerNorm * this.spec.maxSteerRad;
    let steerFL = centerSteer;
    let steerFR = centerSteer;
    if (Math.abs(centerSteer) > 1e-4) {
      const L = this.spec.wheelbase;
      const halfT = this.spec.halfTrack;
      const turnR = L / Math.tan(Math.abs(centerSteer));
      const innerAng = Math.atan(L / Math.max(1.2, turnR - halfT * this.spec.ackermannFactor));
      const outerAng = Math.atan(L / (turnR + halfT * this.spec.ackermannFactor));
      if (centerSteer > 0) {
        // Turning right: FR is inner
        steerFR = innerAng;
        steerFL = outerAng;
      } else {
        // Turning left: FL is inner
        steerFL = -innerAng;
        steerFR = -outerAng;
      }
    }
    this.wheels[0].steerAngle = steerFL;
    this.wheels[1].steerAngle = steerFR;
    this.wheels[2].steerAngle = 0;
    this.wheels[3].steerAngle = 0;

    // =========================================================================
    // 2. TRACK PROJECTION & 4-CORNER SUSPENSION + DYNAMIC WEIGHT TRANSFER
    // =========================================================================
    this.trackProj = this.track.project(this.x, this.z, this.trackHintIdx);
    this.trackHintIdx = this.trackProj.index;

    // Track road slope pitch & lateral banking smoothly for body attitude
    const carAlignDot = fwdX * this.trackProj.fx + fwdZ * this.trackProj.fz;
    const carCrossDot = rightX * this.trackProj.fx + rightZ * this.trackProj.fz;
    const targetRoadPitch = this.trackProj.grade * carAlignDot - Math.sin(this.trackProj.bank) * (-carCrossDot);
    const targetRoadRoll = -Math.sin(this.trackProj.bank) * carAlignDot - this.trackProj.grade * carCrossDot;
    this.roadPitch += (targetRoadPitch - this.roadPitch) * Math.min(1, 18 * dt);
    this.roadRoll += (targetRoadRoll - this.roadRoll) * Math.min(1, 18 * dt);

    // Query road & gutter surface height at each of the 4 wheel contact points
    const surfaces = this.wheels.map((w) => {
      const alongFwd = -w.localZ;
      const wx = this.x + rightX * w.localX + fwdX * alongFwd;
      const wz = this.z + rightZ * w.localX + fwdZ * alongFwd;
      w.worldX = wx;
      w.worldZ = wz;
      return this.track.queryWheelSurface(wx, wz, this.trackHintIdx);
    });

    // Compute 4-corner suspension compression from chassis CG height, dynamic pitch & roll, and local road/gutter height!
    const staticRideHeight = this.spec.cgHeight;
    const avgGroundY =
      (surfaces[0].groundY + surfaces[1].groundY + surfaces[2].groundY + surfaces[3].groundY) * 0.25;
    // Vertical spring-damper equilibrium for chassis CG height (follows road elevation + gutter dips!)
    const targetY = avgGroundY + staticRideHeight;
    const yErr = targetY - this.y;
    const vertAccel = yErr * 160.0 - this.vy * 22.0;
    this.vy += vertAccel * dt;
    this.y += this.vy * dt;
    if (this.y < avgGroundY + 0.30) {
      this.y = avgGroundY + 0.30;
      if (this.vy < 0) this.vy = 0;
    }

    // Dynamic load transfer from chassis pitch (dive/squat) & roll + road banking + gutter drop!
    const totalWeight = this.spec.mass * GRAVITY;
    const frontStaticShare = this.spec.rearAxleZ / this.spec.wheelbase; // ~0.492..0.52
    const rearStaticShare = 1 - frontStaticShare;

    // Aero downforce at speed
    const downforce = 0.5 * AIR_DENSITY * this.spec.downforceCoeff * speed * speed;

    // Dynamic suspension travel & vertical load distribution (conserving total vertical load
    // without double-counting roll/ARB transfer!)
    const downhillWeightShift =
      (-this.spec.mass * GRAVITY * this.trackProj.grade * carAlignDot * this.spec.cgHeight) /
      this.spec.wheelbase;

    const baseLoads = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const surf = surfaces[i];
      const alongFwd = -w.localZ;

      // Visual & physical suspension compression relative to road plane
      const baseComp = 0.072;
      const gutterDroop = surf.inGutter ? -0.022 : 0.0;
      const rawComp = baseComp - this.pitch * alongFwd + this.roll * w.localX + gutterDroop;
      const clampedComp = Math.max(0.01, Math.min(this.spec.suspMaxTravel, rawComp));

      w.compressionVel = (clampedComp - w.compression) / dt;
      w.compression = clampedComp;
      w.worldY = surf.groundY + this.spec.frontTire.radius;

      const c = w.isFront
        ? w.compressionVel >= 0
          ? this.spec.damperBumpF
          : this.spec.damperReboundF
        : w.compressionVel >= 0
          ? this.spec.damperBumpR
          : this.spec.damperReboundR;

      const slopeBias = (w.isFront ? 0.5 : -0.5) * downhillWeightShift;
      const staticBase =
        ((w.isFront ? frontStaticShare : rearStaticShare) * (totalWeight + downforce)) * 0.5 + slopeBias;
      // Add subtle transient damper bump/droop force (e.g. dropping into drainage gutter)
      const gutterRelief = surf.inGutter ? -180 : 0;
      baseLoads[i] = staticBase + Math.max(-450, Math.min(450, c * w.compressionVel * 0.14)) + gutterRelief;
    }

    // Exact inertial weight transfer (longitudinal dive/squat + lateral roll distribution):
    // Braking (longG < 0) loads front, unloads rear!
    const longTransfer =
      (this.spec.mass * (this.longG * GRAVITY) * this.spec.cgHeight) / this.spec.wheelbase;
    // Turning LEFT (latG < 0) shifts weight to OUTER RIGHT wheels (+latTransferTotal)
    const latTransferTotal =
      (-this.spec.mass * (this.latG * GRAVITY) * this.spec.cgHeight) / (2 * this.spec.halfTrack);
    // Front/Rear roll stiffness distribution (computed from actual spring + ARB rates!)
    const frontRollStiff = this.spec.springFront + this.spec.arbFront;
    const rearRollStiff = this.spec.springRear + this.spec.arbRear;
    const frontRollShare = frontRollStiff / (frontRollStiff + rearRollStiff);
    const rearRollShare = 1 - frontRollShare;

    const fzTargets = [
      baseLoads[0] - longTransfer * 0.5 - latTransferTotal * frontRollShare, // FL
      baseLoads[1] - longTransfer * 0.5 + latTransferTotal * frontRollShare, // FR
      baseLoads[2] + longTransfer * 0.5 - latTransferTotal * rearRollShare,  // RL
      baseLoads[3] + longTransfer * 0.5 + latTransferTotal * rearRollShare,  // RR
    ];

    // Clamp per-wheel load so inside tires keep realistic minimum contact on flat tarmac (no 10N hop)
    for (let i = 0; i < 4; i++) {
      this.wheels[i].loadFz = Math.max(420, fzTargets[i]);
      this.wheels[i].surface = surfaces[i].surface;
      this.wheels[i].inGutter = surfaces[i].inGutter;
    }

    // =========================================================================
    // 3. DRIVETRAIN: 4A-GE ENGINE, AUTO/MANUAL GEARBOX, CLUTCH KICK, 2-WAY LSD
    // =========================================================================
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);

    // Auto transmission shifting (smart touge shift logic that holds gears during drifts!)
    const wheelRearAvgOmega = 0.5 * (this.wheels[2].omega + this.wheels[3].omega);
    const absDrift = Math.abs(this.driftAngleDeg);

    if (this.transmissionMode === 'auto' && this.shiftCooldown <= 0) {
      if (this.gear === -1 && throttle > 0.1 && vFwd > -0.5) {
        this.gear = 1;
        this.shiftCooldown = 0.25;
        this.reverseHoldTimer = 0;
      } else if (this.gear === 1 && brake > 0.45 && vFwd < 0.35 && throttle < 0.05 && handbrake < 0.2) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer > 0.45) {
          this.gear = -1;
          this.shiftCooldown = 0.25;
          this.reverseHoldTimer = 0;
        }
      } else {
        this.reverseHoldTimer = 0;
        if (this.gear >= 1) {
          const upRpm = absDrift > 15 ? this.engineSpec.redlineRpm * 0.99 : this.engineSpec.redlineRpm * 0.95;
          const downRpm = this.engineSpec.redlineRpm * 0.44;
          if (this.rpm > upRpm && this.gear < this.spec.forwardGears.length && handbrake < 0.2) {
            this.gear++;
            this.shiftCooldown = 0.22;
          } else if (this.rpm < downRpm && this.gear > 1) {
            this.gear--;
            this.shiftCooldown = 0.22;
            if (speed > 14 && brake > 0.2) this.backfirePulse = 0.9;
          }
        }
      }
    }

    const gearRatio = this.getGearRatio(this.gear);
    const totalRatio = gearRatio * this.spec.finalDrive;

    // Auto-clutch at low speed / launch, OR player clutch kick!
    // Disengage clutch cleanly at standstill when off-throttle so rear wheels never spin at idle!
    let clutchEngagement = 1.0 - manualClutch;
    if (this.gear === 0) clutchEngagement = 0;
    else if (this.shiftCooldown > 0.08) clutchEngagement *= 0.25;
    else if (Math.abs(wheelRearAvgOmega * totalRatio) < (this.engineSpec.idleRpm * Math.PI) / 30) {
      clutchEngagement *= throttle > 0.04 ? 0.55 + 0.45 * throttle : 0.0;
    }

    // Engine torque output (with rev limiter fuel cut)
    const revLimiterCut = this.rpm >= this.engineSpec.limiterRpm ? 0.0 : 1.0;
    const maxTorque = this.sampleEngineTorque(this.rpm);
    const engineTorque =
      throttle * maxTorque * revLimiterCut -
      (1.0 - throttle) * this.engineSpec.engineBrakingNm * Math.max(0, (this.rpm - this.engineSpec.idleRpm) / 4500);

    // Clutch coupling torque between engine flywheel and driveshaft
    const engineOmega = (this.rpm * Math.PI) / 30;
    const driveshaftEngineSideOmega = wheelRearAvgOmega * totalRatio;
    const omegaDiff = engineOmega - driveshaftEngineSideOmega;
    const clutchTorqueRaw = Math.max(
      -this.spec.clutchMaxTorque,
      Math.min(this.spec.clutchMaxTorque, omegaDiff * 48.0 * clutchEngagement)
    );
    const clutchTorque = Math.abs(totalRatio) > 0.01 ? clutchTorqueRaw : 0;

    // Integrate engine RPM
    const dEngineOmega = (engineTorque - clutchTorque) / this.engineSpec.flywheelInertia;
    const nextEngineOmega = engineOmega + dEngineOmega * dt;
    this.rpm = Math.max(
      this.engineSpec.idleRpm * 0.85,
      Math.min(this.engineSpec.limiterRpm + 250, (nextEngineOmega * 30) / Math.PI)
    );

    // Idle stabilization controller
    if (this.rpm < this.engineSpec.idleRpm) {
      this.rpm += (this.engineSpec.idleRpm - this.rpm) * Math.min(1, 12 * dt);
    }

    // Total drive torque arriving at rear differential (before 2-Way LSD split)
    const diffInputTorque = clutchTorque * totalRatio * this.spec.drivetrainEff;

    // 2-Way Mechanical Limited Slip Differential (2-Way LSD):
    // Locks both under acceleration (diffInputTorque > 0) AND deceleration (engine braking < 0)!
    const wRL = this.wheels[2];
    const wRR = this.wheels[3];
    const rearOmegaDiff = wRL.omega - wRR.omega; // >0 means RL spinning faster than RR
    const lsdBias = diffInputTorque >= 0 ? this.spec.lsdLockAccel : this.spec.lsdLockDecel;
    const maxLsdTransfer = this.spec.lsdPreloadNm + Math.abs(diffInputTorque) * lsdBias;
    const lsdLockTorque = Math.max(
      -maxLsdTransfer,
      Math.min(maxLsdTransfer, rearOmegaDiff * 140.0)
    );
    const driveTorqueRL = diffInputTorque * 0.5 - lsdLockTorque;
    const driveTorqueRR = diffInputTorque * 0.5 + lsdLockTorque;

    // =========================================================================
    // 4. PACEJKA TIRE FORCES, WHEEL SPIN DYNAMICS & GUTTER HOOK PHYSICS
    // =========================================================================
    let totalCarFwd = 0;
    let totalCarRight = 0;
    let totalYawTorque = 0;
    let gutterWheelsCount = 0;

    // Downhill gravity component projected onto car local horizontal plane!
    // Road slopes down along +trackForward by `grade` (< 0 downhill):
    // Gravity pull down the slope = -mass * g * grade along trackForward!
    // (Wait: if grade = -0.07, -grade = +0.07 -> pulls car forward downhill! YES!)
    const gravWorldX = -this.spec.mass * GRAVITY * this.trackProj.grade * this.trackProj.fx;
    const gravWorldZ = -this.spec.mass * GRAVITY * this.trackProj.grade * this.trackProj.fz;
    // Lateral road banking pull: positive bank lowers right side (+right), so gravity pulls slightly +right
    const bankGravWorldX = this.spec.mass * GRAVITY * Math.sin(this.trackProj.bank) * this.trackProj.rx;
    const bankGravWorldZ = this.spec.mass * GRAVITY * Math.sin(this.trackProj.bank) * this.trackProj.rz;

    totalCarFwd += (gravWorldX + bankGravWorldX) * fwdX + (gravWorldZ + bankGravWorldZ) * fwdZ;
    totalCarRight += (gravWorldX + bankGravWorldX) * rightX + (gravWorldZ + bankGravWorldZ) * rightZ;

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const surf = surfaces[i];
      const tireSpec = w.isFront ? this.spec.frontTire : this.spec.rearTire;

      // Wheel hub velocity in car local (fwd, right) coordinates
      const vWheelFwd = vFwd + this.yawRate * w.localX;
      const vWheelRight = vRight + this.yawRate * w.localZ;

      // Rotate velocity into wheel contact frame
      const cosD = Math.cos(w.steerAngle);
      const sinD = Math.sin(w.steerAngle);
      const vLong = vWheelFwd * cosD + vWheelRight * sinD;
      const vLat = -vWheelFwd * sinD + vWheelRight * cosD;

      // Wheel rim surface speed
      const vWheelSpin = w.omega * tireSpec.radius;

      // Regularized longitudinal slip ratio (stable down to 0 m/s!)
      const vLongDenom = Math.max(1.2, Math.abs(vLong), Math.abs(vWheelSpin) * 0.25);
      const slipRatio = (vWheelSpin - vLong) / vLongDenom;

      // Instantaneous target lateral slip angle with tire relaxation-length transient lag!
      const targetSlipAngle = Math.atan2(vLat, Math.max(1.2, Math.abs(vLong)));
      const relaxRate = Math.max(8.0, Math.abs(vLong) / tireSpec.relaxationLength);
      this.slipAngleState[i] += (targetSlipAngle - this.slipAngleState[i]) * Math.min(1, relaxRate * dt);

      // Low-speed fade on slip angle so car doesn't jitter at standstill
      const lowSpeedFade = Math.min(1, speed / 0.8);
      const slipAngle = this.slipAngleState[i] * lowSpeedFade;

      w.slipRatio = slipRatio;
      w.slipAngle = slipAngle;

      // Combined-slip Pacejka Magic Formula forces
      const res = computeCombinedTireForces(
        w.loadFz,
        slipRatio,
        slipAngle,
        surf.mu,
        w.tireTemp,
        tireSpec
      );

      // Rolling resistance
      const rollingF = -Math.sign(vLong) * tireSpec.rollingResistance * w.loadFz * Math.min(1, Math.abs(vLong) / 0.5);

      w.fx = res.fx + rollingF;
      w.fy = res.fy;
      w.sat = res.sat;
      w.muEffective = res.muEff;

      // Transform wheel forces back into car (fwd, right) frame
      let fCarFwd = w.fx * cosD - w.fy * sinD;
      let fCarRight = w.fx * sinD + w.fy * cosD;

      // =======================================================================
      // INITIAL D SIGNATURE: GUTTER HOOK PHYSICS (水溝蓋跑法)
      // When inside tire sits in recessed hairpin gutter & centrifugal slide pushes
      // it outward toward the road lip, the vertical step hooks the tire sidewall
      // and generates real extra inward centripetal force toward the apex!
      // =======================================================================
      w.gutterForce = 0;
      if (surf.inGutter && w.loadFz > 150 && speed > 4.0) {
        gutterWheelsCount++;
        // Outward velocity perpendicular to track (positive when sliding away from gutter apex)
        const vPerpTrack = this.vx * this.trackProj.rx + this.vz * this.trackProj.rz;
        // `gutterSide` is -1 for left gutter, +1 for right gutter.
        // Sliding AWAY from the gutter means `vPerpTrack * (-gutterSide) > 0`
        const outwardSlideSpeed = -vPerpTrack * surf.gutterSide;
        // Also centrifugal tendency even before sliding outward: turning into gutter side!
        const corneringIntoGutter =
          (surf.gutterSide === -1 && this.trackProj.kappa < -0.01) ||
          (surf.gutterSide === 1 && this.trackProj.kappa > 0.01);

        if (corneringIntoGutter && surf.gutterPenetration > 0.05) {
          // Physical sidewall hooking reaction force: scales with vertical load Fz + speed^2/R,
          // realistically capped so entering way too fast still hops out!
          const centripetalDemand = w.loadFz * 0.72 * surf.gutterPenetration;
          const slideCatch = Math.max(0, outwardSlideSpeed) * 650.0 * surf.gutterPenetration;
          const hookMag = Math.min(w.loadFz * 1.15, centripetalDemand + slideCatch);
          w.gutterForce = hookMag;

          // Project world inward hook force into car (fwd, right) frame
          const hWorldX = surf.gutterWallForceDirX * hookMag;
          const hWorldZ = surf.gutterWallForceDirZ * hookMag;
          fCarFwd += hWorldX * fwdX + hWorldZ * fwdZ;
          fCarRight += hWorldX * rightX + hWorldZ * rightZ;
        }
      }

      totalCarFwd += fCarFwd;
      totalCarRight += fCarRight;
      // Verified right-handed yaw torque around +Y: tau_y = lz * F_right + lx * F_fwd
      totalYawTorque += w.localZ * fCarRight + w.localX * fCarFwd;

      // Wheel angular dynamics (drive torque + brake torque + handbrake - tire reaction torque)
      const driveT = i === 2 ? driveTorqueRL : i === 3 ? driveTorqueRR : 0;
      const serviceBrakeMax = (w.isFront ? this.spec.maxBrakeTorqueF : this.spec.maxBrakeTorqueR) * brake;
      const eBrakeMax = !w.isFront ? this.spec.handbrakeTorque * handbrake : 0;
      const totalBrakeCap = serviceBrakeMax + eBrakeMax;

      const tireReactionTorque = res.fx * tireSpec.radius;
      let netWheelTorque = driveT - tireReactionTorque;

      // Apply friction braking opposing current wheel angular velocity (proper static clamp at 0)
      if (totalBrakeCap > 0) {
        const omegaIfNoBrake = w.omega + (netWheelTorque / tireSpec.inertia) * dt;
        const maxDeltaOmega = (totalBrakeCap / tireSpec.inertia) * dt;
        if (Math.abs(omegaIfNoBrake) <= maxDeltaOmega) {
          w.omega = 0;
        } else {
          w.omega = omegaIfNoBrake - Math.sign(omegaIfNoBrake) * maxDeltaOmega;
        }
      } else {
        w.omega += (netWheelTorque / tireSpec.inertia) * dt;
      }

      // Clamp wheel omega safely
      w.omega = Math.max(-220, Math.min(260, w.omega));
      w.spinAngle += w.omega * dt;

      // Tire heating & cooling model + skid intensity for smoke / tire marks / screech audio!
      const slipVel = Math.hypot(vWheelSpin - vLong, vLat);
      const frictionPower = Math.min(40000, slipVel * Math.hypot(res.fx, res.fy));
      const heatRate = (frictionPower / 22000) * 6.5;
      const coolRate = (w.tireTemp - 42) * (0.04 + speed * 0.0025);
      w.tireTemp = Math.max(35, Math.min(130, w.tireTemp + (heatRate - coolRate) * dt));

      const movingOrBurnout = speed > 3.2 || Math.abs(vWheelSpin) > 5.5;
      const rawSkid = movingOrBurnout
        ? Math.max(0, (res.slipTotal - 0.95) * 0.72) *
          Math.max(0, Math.min(1, (slipVel - 2.0) / 5.5)) *
          Math.min(1, w.loadFz / 1000)
        : 0;
      w.skidIntensity = Math.max(0, Math.min(1, rawSkid));
    }

    this.isGutterHooked = gutterWheelsCount > 0 && this.wheels.some((w) => w.gutterForce > 400);

    // =========================================================================
    // 5. AERODYNAMIC DRAG, RIGID-BODY INTEGRATION, PITCH & ROLL DYNAMICS
    // =========================================================================
    const dragMag = 0.5 * AIR_DENSITY * this.spec.dragCoeffArea * speed * speed;
    if (speed > 0.05) {
      totalCarFwd -= (vFwd / speed) * dragMag;
      totalCarRight -= (vRight / speed) * dragMag;
    }

    // Yaw aerodynamic + straight-line caster stability + Initial D hairpin drift dynamics
    totalYawTorque -= this.yawRate * (260 + speed * 14.0);
    if (this.assistMode === 'sat-assist' && speed > 3.5) {
      const absBeta = Math.abs(beta);
      // 1. Straight-line stability: whenever driver releases Left/Right arrows, smoothly settle
      //    yawRate & residual lateral slide so the car tracks dead-straight effortlessly!
      if (Math.abs(rawSteer) < 0.05) {
        const straightBlend = Math.max(0, Math.min(1, 1.0 - (absBeta - 0.14) / 0.28));
        totalYawTorque -= this.yawRate * (1450 + speed * 50.0) * straightBlend;
        if (absBeta < 0.35 && handbrake < 0.1) {
          totalCarRight -= vRight * this.spec.mass * 1.65 * straightBlend;
        }
      }

      // 2. Power-On Drift Maintenance: when the driver is actively steering INTO a turn while
      //    drifting (or tapping handbrake) with throttle applied, sustain a lively, fluid
      //    20°–35° drift rotation instead of understeering straight out of the hairpin!
      if (Math.abs(steerShaped) > 0.35 && (throttle > 0.3 || handbrake > 0.2) && speed > 8.0) {
        const turnSign = -Math.sign(steerShaped); // +yawRate for Left (-steer), -yawRate for Right (+steer)
        const targetDriftBeta = -turnSign * 0.44; // ~25 deg sweet-spot drift angle (beta opposite to steer)
        const currentBetaIntoTurn = beta * Math.sign(targetDriftBeta);
        // If already initiated (absBeta > 8° or handbrake pulled) and below target 26° drift angle,
        // apply smooth rear power-over yaw moment so the tail glides cleanly through the entire hairpin!
        if ((absBeta > 0.12 || handbrake > 0.2) && currentBetaIntoTurn < 0.42) {
          const deficit = Math.max(0, 0.42 - currentBetaIntoTurn);
          const powerOverTorque =
            turnSign * deficit * Math.abs(steerShaped) * (0.45 + 0.55 * throttle + 0.55 * handbrake) * 2400;
          totalYawTorque += powerOverTorque;
        }
      }

      // 3. Smooth drift angle ceiling: if nose keeps over-rotating past 22°, cushion yaw spin smoothly
      const overRotating = beta * this.yawRate > 0;
      if (overRotating && absBeta > 0.38) {
        const excessAngle = absBeta - 0.38;
        totalYawTorque -= Math.sign(this.yawRate) * excessAngle * (3800 + Math.abs(this.yawRate) * 2400);
      }

      // 4. True Drift Cornering Carve & Speed Scrub:
      //    When sliding sideways through a corner, real tire scrub trims excess entry speed smoothly
      //    while angled thrust + sidewall bite curves the car's trajectory tightly around the hairpin!
      if (absBeta > 0.09) {
        const turnDir = -Math.sign(beta); // drifting RIGHT (beta < 0) => +right
        const holdingTurn = steerShaped * turnDir > 0.1;
        const steerBoost = holdingTurn ? 1.35 : 0.72;
        const throttleBoost = 0.65 + 0.55 * throttle;
        const carveForce =
          turnDir *
          Math.min(1.15, (absBeta - 0.06) / 0.26) *
          steerBoost *
          throttleBoost *
          this.spec.mass *
          6.8;
        totalCarRight += carveForce;

        // Realistic sideways tire scrub trims excessive hairpin entry speed (>58 km/h) cleanly
        if (speed > 16.0 && holdingTurn) {
          totalCarFwd -= (speed - 16.0) * Math.min(1.0, absBeta / 0.32) * this.spec.mass * 0.62;
        }
      }
    }

    const aFwd = totalCarFwd / this.spec.mass;
    const aRight = totalCarRight / this.spec.mass;

    // Smoothly track G-forces for telemetry, weight transfer & Fujiwara water cup
    const targetLongG = aFwd / GRAVITY;
    const targetLatG = aRight / GRAVITY;
    this.prevLongG = this.longG;
    this.prevLatG = this.latG;
    this.longG += (targetLongG - this.longG) * Math.min(1, 28 * dt);
    this.latG += (targetLatG - this.latG) * Math.min(1, 28 * dt);

    // Integrate linear velocity in world coordinates
    const axWorld = aFwd * fwdX + aRight * rightX;
    const azWorld = aFwd * fwdZ + aRight * rightZ;
    this.vx += axWorld * dt;
    this.vz += azWorld * dt;

    // Complete standstill hold when brake/handbrake pressed at crawl speed
    if (speed < 0.35 && throttle < 0.05 && (brake > 0.1 || handbrake > 0.1)) {
      this.vx *= Math.max(0, 1 - 24 * dt);
      this.vz *= Math.max(0, 1 - 24 * dt);
      this.yawRate *= Math.max(0, 1 - 24 * dt);
    }

    // Integrate yaw
    const yawAccel = totalYawTorque / this.spec.Iz;
    this.yawRate += yawAccel * dt;
    this.yaw += this.yawRate * dt;

    // Integrate visual & physical chassis pitch (brake dive / accel squat) & roll (body lean)
    // Braking (aFwd < 0) -> nose dips (pitch < 0). Accel (aFwd > 0) -> nose lifts (pitch > 0).
    const pitchTorque = aFwd * this.spec.mass * this.spec.cgHeight * 0.42 - this.pitch * 36000 - this.pitchRate * 4200;
    this.pitchRate += (pitchTorque / this.spec.Iy) * dt;
    this.pitch = Math.max(-0.085, Math.min(0.085, this.pitch + this.pitchRate * dt));

    // Turning left (aRight < 0) -> body rolls RIGHT (roll < 0 in our sign convention? Check:
    // earlier `localChassisY = y - roll * localX`: if roll < 0, right side `localX > 0` goes UP!
    // Wait: turning LEFT should lower the RIGHT side (`localX > 0` goes DOWN) => `roll` should be POSITIVE!
    // Let's check: `-roll * (+0.68) < 0` when `roll > 0` -> RIGHT side lowers -> body leans RIGHT!
    // So turning LEFT (`aRight < 0`) drives `+roll` => torque proportional to `-aRight`!
    const rollTorque = -aRight * this.spec.mass * this.spec.cgHeight * 0.55 - this.roll * 16500 - this.rollRate * 1850;
    this.rollRate += (rollTorque / this.spec.Ix) * dt;
    this.roll = Math.max(-0.11, Math.min(0.11, this.roll + this.rollRate * dt));

    // Update position
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // =========================================================================
    // 6. GUARDRAIL BOUNDARY COLLISION (EXACT MATCH TO BLENDER GUARDRAILS)
    // =========================================================================
    const postProj = this.track.project(this.x, this.z, this.trackHintIdx);
    const maxLat = this.track.data.guardrailOffset - 0.88; // Half car width clearance
    if (Math.abs(postProj.lateralOffset) > maxLat) {
      const side = Math.sign(postProj.lateralOffset);
      const excess = Math.abs(postProj.lateralOffset) - maxLat;
      // Push car cleanly back inside guardrail
      this.x -= postProj.rx * side * excess;
      this.z -= postProj.rz * side * excess;

      // Normal velocity into guardrail
      const vn = (this.vx * postProj.rx + this.vz * postProj.rz) * side;
      if (vn > 0) {
        // Guardrail impact impulse + smooth glance-off along track direction (never dead-sticks nose-in!)
        const restitution = 0.18;
        this.vx -= postProj.rx * side * vn * (1 + restitution);
        this.vz -= postProj.rz * side * vn * (1 + restitution);
        // Tangential scrape drag (lighter so you glance smoothly along the rail)
        this.vx *= 0.985;
        this.vz *= 0.985;
        this.yawRate *= 0.55;

        // Gently deflect nose away from the wall toward track tangent so car never gets wedged at 1 km/h!
        const trackYaw = -Math.atan2(postProj.fx, -postProj.fz);
        let yawDiff = trackYaw - this.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        this.yaw += yawDiff * Math.min(0.28, 6.0 * dt);

        if (vn > 1.2) {
          this.guardrailImpact = Math.min(1.0, vn / 12.0);
          if (vn > 4.2) {
            this.currentCombo = 0;
            this.comboMultiplier = 1.0;
          }
        }
      }
    }

    // =========================================================================
    // 7. FUJIWARA PAPER CUP WATER PHYSICS (2D Damped Slosh Pendulum)
    // =========================================================================
    const jerkLat = (this.latG - this.prevLatG) / dt;
    const jerkLong = (this.longG - this.prevLongG) / dt;
    const cupStiff = 28.0;
    const cupDamp = 4.6;
    // Water sloshes opposite to acceleration + sensitive to abrupt jerky inputs!
    const accCupX = -this.latG * 18.0 - Math.max(-18, Math.min(18, jerkLat * 0.22)) - cupStiff * this.waterCup.tiltX - cupDamp * this.waterCup.velX;
    const accCupZ = -this.longG * 16.0 - Math.max(-18, Math.min(18, jerkLong * 0.22)) - cupStiff * this.waterCup.tiltZ - cupDamp * this.waterCup.velZ;
    this.waterCup.velX += accCupX * dt;
    this.waterCup.velZ += accCupZ * dt;
    this.waterCup.tiltX = Math.max(-1.4, Math.min(1.4, this.waterCup.tiltX + this.waterCup.velX * dt));
    this.waterCup.tiltZ = Math.max(-1.4, Math.min(1.4, this.waterCup.tiltZ + this.waterCup.velZ * dt));

    const sloshMag = Math.hypot(this.waterCup.tiltX, this.waterCup.tiltZ);
    if (sloshMag > 0.72 && this.waterCup.waterLevel > 0) {
      this.waterCup.spilling = true;
      this.waterCup.waterLevel = Math.max(0, this.waterCup.waterLevel - (sloshMag - 0.72) * 28.0 * dt);
    } else {
      this.waterCup.spilling = false;
    }

    // =========================================================================
    // 8. TIMING & DRIFT SCORING
    // =========================================================================
    if (!this.runStarted && speed > 2.5) {
      this.runStarted = true;
    }
    if (this.runStarted && !this.runFinished) {
      this.lapTime += dt;
      if (this.trackProj.s >= this.track.data.finishS) {
        this.runFinished = true;
        if (this.bestLapTime === null || this.lapTime < this.bestLapTime) {
          this.bestLapTime = this.lapTime;
        }
        // Bank remaining combo
        this.driftScore += Math.round(this.currentCombo * this.comboMultiplier);
        this.currentCombo = 0;
      }
    }

    // Drift detection: meaningful slip angle (>11 deg) + forward speed (>22 km/h)
    const speedKmh = speed * 3.6;
    const rearSkidding = this.wheels[2].skidIntensity > 0.12 || this.wheels[3].skidIntensity > 0.12;
    this.isDrifting = absDrift > 11.0 && speedKmh > 22.0 && (rearSkidding || absDrift > 16.0);

    if (this.isDrifting) {
      this.comboTimer = 1.65;
      if (absDrift > this.maxDriftAngle) this.maxDriftAngle = absDrift;
      const angleFactor = Math.min(2.2, absDrift / 26.0);
      const speedFactor = Math.min(2.0, speedKmh / 65.0);
      const gutterBonus = this.isGutterHooked ? 1.85 : 1.0;
      const wallProximity =
        Math.abs(this.trackProj.lateralOffset) > this.track.data.roadHalfWidth - 0.8 ? 1.35 : 1.0;
      this.currentCombo += 180.0 * angleFactor * speedFactor * gutterBonus * wallProximity * dt;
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
