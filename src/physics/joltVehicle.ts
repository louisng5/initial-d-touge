import initJolt from 'jolt-physics/wasm-compat';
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
import { CarTelemetry } from './carPhysics';

type JoltModule = Awaited<ReturnType<typeof initJolt>>;

let joltPromise: Promise<JoltModule> | null = null;

export function loadJolt(): Promise<JoltModule> {
  if (!joltPromise) {
    joltPromise = initJolt();
  }
  return joltPromise;
}

const LAYER_NON_MOVING = 0;
const LAYER_MOVING = 1;
const NUM_OBJECT_LAYERS = 2;

function expDecay(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

/**
 * AAA 3D Vehicle Physics Engine powered by Jolt Physics (C++ -> WebAssembly)
 * using Jolt's native `VehicleConstraint` + `WheeledVehicleController` + `VehicleCollisionTesterCastCylinder`
 * rolling directly over a real 3D Mt. Akina `MeshShape` collider (road + recessed drainage gutters + guardrails).
 */
export class JoltDriftCar {
  public readonly spec: CarSpec;
  public engineSpec: EngineSpec;
  public readonly track: TougeTrack;

  private Jolt: JoltModule;
  private joltInterface: InstanceType<JoltModule['JoltInterface']>;
  private physicsSystem: ReturnType<InstanceType<JoltModule['JoltInterface']>['GetPhysicsSystem']>;
  private bodyInterface: ReturnType<
    ReturnType<InstanceType<JoltModule['JoltInterface']>['GetPhysicsSystem']>['GetBodyInterface']
  >;
  private carBody: InstanceType<JoltModule['Body']>;
  private vehicleConstraint: InstanceType<JoltModule['VehicleConstraint']>;
  private stepListener: InstanceType<JoltModule['VehicleConstraintStepListener']>;
  private tireCallbacks: InstanceType<JoltModule['WheeledVehicleControllerCallbacksJS']>;
  private controller: InstanceType<JoltModule['WheeledVehicleController']>;
  private wheelSettingsList: InstanceType<JoltModule['WheelSettingsWV']>[] = [];
  public wheelLocalY: [number, number, number, number] = [0.295, 0.295, 0.295, 0.295];

  // Mode settings: 'sat-assist' = Jolt + gentle keyboard SAT counter-steer, 'sim' = Jolt Raw Sim
  public assistMode: AssistMode = 'sat-assist';
  public transmissionMode: TransmissionMode = 'auto';

  // World rigid-body state synced from Jolt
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

  // Drivetrain & telemetry state
  public rpm = 1000;
  public gear = 1;
  public steerInputFiltered = 0;
  public effectiveSteer = 0;
  public latG = 0;
  public longG = 0;
  private prevLatG = 0;
  private prevLongG = 0;
  private prevVFwd = 0;
  private prevVRight = 0;
  public prevThrottle = 0;
  private lastBrake = 0;
  private lastHandbrake = 0;
  private lastClutch = 0;
  private handbrakeHoldTimer = 0;
  public backfirePulse = 0;
  public guardrailImpact = 0;
  private prevGear = 1;

  // Wheels [FL, FR, RL, RR]
  public wheels: WheelState[];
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

  // Max physics sub-step (120Hz crisp Jolt solver!)
  public static readonly FIXED_DT = 1 / 120;

  private constructor(
    Jolt: JoltModule,
    track: TougeTrack,
    spec: CarSpec = AE86_SPEC,
    engineId: EngineSpecId = 'stock-4age'
  ) {
    this.Jolt = Jolt;
    this.track = track;
    this.spec = spec;
    this.engineSpec = ENGINE_SPECS[engineId];
    this.trackProj = track.sampleAtS(track.data.startS);
    this.wheels = this.createInitialWheels();

    // 1. Initialize Jolt Physics World with 2 object layers (NON_MOVING track, MOVING vehicle)
    const settings = new Jolt.JoltSettings();
    settings.mMaxWorkerThreads = 0; // Single-threaded deterministic WASM

    const objectFilter = new Jolt.ObjectLayerPairFilterTable(NUM_OBJECT_LAYERS);
    objectFilter.EnableCollision(LAYER_NON_MOVING, LAYER_MOVING);
    objectFilter.EnableCollision(LAYER_MOVING, LAYER_MOVING);

    const BP_LAYER_NON_MOVING = new Jolt.BroadPhaseLayer(0);
    const BP_LAYER_MOVING = new Jolt.BroadPhaseLayer(1);
    const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(NUM_OBJECT_LAYERS, 2);
    bpInterface.MapObjectToBroadPhaseLayer(LAYER_NON_MOVING, BP_LAYER_NON_MOVING);
    bpInterface.MapObjectToBroadPhaseLayer(LAYER_MOVING, BP_LAYER_MOVING);
    Jolt.destroy(BP_LAYER_NON_MOVING);
    Jolt.destroy(BP_LAYER_MOVING);

    settings.mObjectLayerPairFilter = objectFilter;
    settings.mBroadPhaseLayerInterface = bpInterface;
    settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
      bpInterface,
      2,
      objectFilter,
      NUM_OBJECT_LAYERS
    );

    this.joltInterface = new Jolt.JoltInterface(settings);
    Jolt.destroy(settings);

    this.physicsSystem = this.joltInterface.GetPhysicsSystem();
    this.bodyInterface = this.physicsSystem.GetBodyInterface();

    // Standard gravity (0, -9.81, 0)
    const grav = new Jolt.Vec3(0, -9.81, 0);
    this.physicsSystem.SetGravity(grav);
    Jolt.destroy(grav);

    // 2. Build real 3D Akina Road + Recessed Drainage Gutters + Guardrail MeshShape Colliders!
    this.buildAkinaTrackColliders();

    // 3. Build AE86 Chassis Rigid Body & Jolt WheeledVehicleController!
    const { body, constraint, stepListener, tireCallbacks, controller } = this.buildAE86Vehicle();
    this.carBody = body;
    this.vehicleConstraint = constraint;
    this.stepListener = stepListener;
    this.tireCallbacks = tireCallbacks;
    this.controller = controller;

    this.resetToStart();
  }

  public static async create(
    track: TougeTrack,
    spec: CarSpec = AE86_SPEC,
    engineId: EngineSpecId = 'stock-4age'
  ): Promise<JoltDriftCar> {
    const Jolt = await loadJolt();
    return new JoltDriftCar(Jolt, track, spec, engineId);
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
      muEffective: 1.1,
      inGutter: false,
      gutterForce: 0,
      surface: 'asphalt',
      tireTemp: 58,
      skidIntensity: 0,
      worldX: 0,
      worldY: 0,
      worldZ: 0,
    }));
  }

  /**
   * Construct exact 3D Jolt MeshShape colliders matching Blender's `akina_downhill.glb`:
   * - Smooth crowned & banked tarmac surface
   * - Real recessed 0.14m deep drainage gutters on active hairpin insides (tires physically drop in!)
   * - Clean low-friction vertical guardrail walls along ±guardrailOffset
   */
  private buildAkinaTrackColliders() {
    const Jolt = this.Jolt;
    const pts = this.track.points;
    const { roadHalfWidth, gutterWidth, gutterDepth, guardrailOffset } = this.track.data;

    // 1. Road + Recessed Drainage Gutters + Shoulders MeshShape
    // CRITICAL 3D GEOMETRY: Subdivide road LATERALLY into 16 narrow 0.65m strips (and 2x longitudinally = 1.0m)
    // so quads on 20m-radius downhill hairpins stay near-square (~0.65m x 1.0m) and coplanar — eliminating the
    // 2.3° sawtooth washboard caused by wide 10.4m twisted quads!
    const roadVerts = new Jolt.VertexList();
    const roadTris = new Jolt.IndexedTriangleList();
    const roadMats = new Jolt.PhysicsMaterialList();

    const roadSubCols = 16; // 17 vertices across [-roadHalfWidth, +roadHalfWidth] => 0.65m strips!
    // Left side (4) + Road (17) + Right side (4) = 25 vertices per cross-section
    const cols = 4 + (roadSubCols + 1) + 4;
    const pushVert = (list: InstanceType<JoltModule['VertexList']>, x: number, y: number, z: number) => {
      const f = new Jolt.Float3(x, y, z);
      list.push_back(f);
      Jolt.destroy(f);
    };

    interface SmoothSection {
      x: number;
      y: number;
      z: number;
      rx: number;
      rz: number;
      bank: number;
      gutter: number;
    }

    // 2x Catmull-Rom upsampling (1.0m longitudinal spacing -> clean ~1.5:1 quad aspect ratio!)
    const smoothPts: SmoothSection[] = [];
    const subDiv = 2;
    const catmull = (p0: number, p1: number, p2: number, p3: number, t: number) => {
      const t2 = t * t;
      const t3 = t2 * t;
      return (
        0.5 *
        (2 * p1 +
          (-p0 + p2) * t +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
          (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
      );
    };

    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const steps = i === pts.length - 2 ? subDiv : subDiv - 1;
      for (let k = 0; k <= steps; k++) {
        const t = k / subDiv;
        const x = catmull(p0.x, p1.x, p2.x, p3.x, t);
        const y = catmull(p0.y, p1.y, p2.y, p3.y, t);
        const z = catmull(p0.z, p1.z, p2.z, p3.z, t);
        let rx = catmull(p0.rx, p1.rx, p2.rx, p3.rx, t);
        let rz = catmull(p0.rz, p1.rz, p2.rz, p3.rz, t);
        const rLen = Math.hypot(rx, rz) || 1;
        rx /= rLen;
        rz /= rLen;
        const bank = catmull(p0.bank, p1.bank, p2.bank, p3.bank, t);
        const gutter = t < 0.5 ? p1.gutter : p2.gutter;
        smoothPts.push({ x, y, z, rx, rz, bank, gutter });
      }
    }

    const samplePt = (p: SmoothSection, lat: number, dy: number): [number, number, number] => {
      const bankDy = -lat * Math.sin(p.bank);
      return [p.x + p.rx * lat, p.y + bankDy + dy, p.z + p.rz * lat];
    };

    for (let i = 0; i < smoothPts.length; i++) {
      const p = smoothPts[i];
      const lDepth = p.gutter === -1 ? -gutterDepth : -0.015;
      const rDepth = p.gutter === 1 ? -gutterDepth : -0.015;

      const profile: [number, number][] = [
        [-guardrailOffset - 0.3, 0.02],
        [-(roadHalfWidth + gutterWidth), p.gutter === -1 ? 0.03 : 0.0],
        [-(roadHalfWidth + gutterWidth - 0.07), lDepth],
        [-(roadHalfWidth + 0.07), lDepth],
      ];
      for (let c = 0; c <= roadSubCols; c++) {
        const lat = -roadHalfWidth + (2 * roadHalfWidth * c) / roadSubCols;
        profile.push([lat, 0.0]);
      }
      profile.push(
        [roadHalfWidth + 0.07, rDepth],
        [roadHalfWidth + gutterWidth - 0.07, rDepth],
        [roadHalfWidth + gutterWidth, p.gutter === 1 ? 0.03 : 0.0],
        [guardrailOffset + 0.3, 0.02]
      );

      for (const [lat, dy] of profile) {
        const [vx, vy, vz] = samplePt(p, lat, dy);
        pushVert(roadVerts, vx, vy, vz);
      }
    }

    const pushQuad = (
      tris: InstanceType<JoltModule['IndexedTriangleList']>,
      a: number,
      b: number,
      c: number,
      d: number
    ) => {
      // Winding so surface normal points UP (+Y): (b - a) = +X, (c - a) = +X - Z => (+X) x (-Z) = +Y!
      const t1 = new Jolt.IndexedTriangle(a, b, c, 0);
      const t2 = new Jolt.IndexedTriangle(a, c, d, 0);
      tris.push_back(t1);
      tris.push_back(t2);
      Jolt.destroy(t1);
      Jolt.destroy(t2);
    };

    for (let i = 0; i < smoothPts.length - 1; i++) {
      const r0 = i * cols;
      const r1 = (i + 1) * cols;
      for (let j = 0; j < cols - 1; j++) {
        pushQuad(roadTris, r0 + j, r0 + j + 1, r1 + j + 1, r1 + j);
      }
    }

    const roadMeshSettings = new Jolt.MeshShapeSettings(roadVerts, roadTris, roadMats);
    // Ignore shallow internal road triangle seams (< 45°) so wheels roll glass-smooth!
    roadMeshSettings.mActiveEdgeCosThresholdAngle = Math.cos((45 * Math.PI) / 180);
    const roadShapeRes = roadMeshSettings.Create();
    const roadPos = new Jolt.RVec3(0, 0, 0);
    const roadQuat = Jolt.Quat.prototype.sIdentity();
    const roadBodySettings = new Jolt.BodyCreationSettings(
      roadShapeRes.Get(),
      roadPos,
      roadQuat,
      Jolt.EMotionType_Static,
      LAYER_NON_MOVING
    );
    roadBodySettings.mFriction = 1.0;
    roadBodySettings.mRestitution = 0.05;
    this.bodyInterface.CreateAndAddBody(roadBodySettings, Jolt.EActivation_DontActivate);

    Jolt.destroy(roadBodySettings);
    Jolt.destroy(roadPos);
    Jolt.destroy(roadMeshSettings);
    Jolt.destroy(roadVerts);
    Jolt.destroy(roadTris);
    Jolt.destroy(roadMats);

    // 2. Smooth Low-Friction Guardrail Walls (Left & Right) so cars glance cleanly along guardrails!
    const wallVerts = new Jolt.VertexList();
    const wallTris = new Jolt.IndexedTriangleList();
    const wallMats = new Jolt.PhysicsMaterialList();

    for (const side of [-1, 1] as const) {
      const baseIdx = wallVerts.size();
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const [bx, by, bz] = samplePt(p, side * guardrailOffset, -0.2);
        const [tx, ty, tz] = samplePt(p, side * guardrailOffset, 1.8);
        pushVert(wallVerts, bx, by, bz);
        pushVert(wallVerts, tx, ty, tz);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const b0 = baseIdx + i * 2;
        const t0 = b0 + 1;
        const b1 = b0 + 2;
        const t1 = b0 + 3;
        // Double-sided wall quads so neither side can ever tunnel through
        const tri1 = new Jolt.IndexedTriangle(b0, b1, t1, 0);
        const tri2 = new Jolt.IndexedTriangle(b0, t1, t0, 0);
        const tri3 = new Jolt.IndexedTriangle(b0, t1, b1, 0);
        const tri4 = new Jolt.IndexedTriangle(b0, t0, t1, 0);
        wallTris.push_back(tri1);
        wallTris.push_back(tri2);
        wallTris.push_back(tri3);
        wallTris.push_back(tri4);
        Jolt.destroy(tri1);
        Jolt.destroy(tri2);
        Jolt.destroy(tri3);
        Jolt.destroy(tri4);
      }
    }

    const wallMeshSettings = new Jolt.MeshShapeSettings(wallVerts, wallTris, wallMats);
    const wallShapeRes = wallMeshSettings.Create();
    const wallPos = new Jolt.RVec3(0, 0, 0);
    const wallBodySettings = new Jolt.BodyCreationSettings(
      wallShapeRes.Get(),
      wallPos,
      roadQuat,
      Jolt.EMotionType_Static,
      LAYER_NON_MOVING
    );
    wallBodySettings.mFriction = 0.12; // Smooth metallic slide along guardrail!
    wallBodySettings.mRestitution = 0.15;
    this.bodyInterface.CreateAndAddBody(wallBodySettings, Jolt.EActivation_DontActivate);

    Jolt.destroy(wallBodySettings);
    Jolt.destroy(wallPos);
    Jolt.destroy(wallMeshSettings);
    Jolt.destroy(wallVerts);
    Jolt.destroy(wallTris);
    Jolt.destroy(wallMats);
  }

  private buildAE86Vehicle() {
    const Jolt = this.Jolt;

    // AE86 Chassis Shape in exact Blender AE86_Root space (y = 0 at road contact):
    // Box spans y = 0.22..0.90 (center at y = 0.56), CoM offset -0.14 => CG height = 0.42m!
    const halfExt = new Jolt.Vec3(0.76, 0.34, 1.95);
    const boxSettings = new Jolt.BoxShapeSettings(halfExt, 0.05);
    const boxPos = new Jolt.Vec3(0, 0.56, 0);
    const idQuat = Jolt.Quat.prototype.sIdentity();
    const rtSettings = new Jolt.RotatedTranslatedShapeSettings(boxPos, idQuat, boxSettings);
    const comOffset = new Jolt.Vec3(0, -0.14, 0);
    const comShapeSettings = new Jolt.OffsetCenterOfMassShapeSettings(comOffset, rtSettings);
    const shapeRes = comShapeSettings.Create();

    const startPose = this.track.getStartPose();
    const spawnPos = new Jolt.RVec3(startPose.x, startPose.y + 0.15, startPose.z);
    const axisY = new Jolt.Vec3(0, 1, 0);
    const spawnQuat = Jolt.Quat.prototype.sRotation(axisY, startPose.yaw);

    const bodySettings = new Jolt.BodyCreationSettings(
      shapeRes.Get(),
      spawnPos,
      spawnQuat,
      Jolt.EMotionType_Dynamic,
      LAYER_MOVING
    );
    bodySettings.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
    bodySettings.mMassPropertiesOverride.mMass = this.spec.mass; // 940 kg AE86!
    bodySettings.mAngularDamping = 0.14;
    bodySettings.mLinearDamping = 0.03;

    const carBody = this.bodyInterface.CreateBody(bodySettings);
    this.bodyInterface.AddBody(carBody.GetID(), Jolt.EActivation_Activate);

    Jolt.destroy(halfExt);
    Jolt.destroy(boxPos);
    Jolt.destroy(comOffset);
    // comShapeSettings owns Ref<ShapeSettings> to rtSettings -> boxSettings; only destroy outermost!
    Jolt.destroy(comShapeSettings);
    Jolt.destroy(spawnPos);
    Jolt.destroy(axisY);
    Jolt.destroy(bodySettings);

    // Jolt VehicleConstraintSettings (Forward = -Z, Up = +Y to match Blender/Three.js 1:1!)
    const vehicleSettings = new Jolt.VehicleConstraintSettings();
    vehicleSettings.mUp = new Jolt.Vec3(0, 1, 0);
    vehicleSettings.mForward = new Jolt.Vec3(0, 0, -1);
    vehicleSettings.mMaxPitchRollAngle = (55 * Math.PI) / 180;

    // Build 4 WheelSettingsWV (FL=0, FR=1, RL=2, RR=3) in AE86_Root space!
    // Attachment y = 0.54, rest suspension length ~0.245 => hub at y = 0.295 (tire radius 0.295 -> touches y = 0.0!)
    const wheelConfigs = [
      { x: -0.68, y: 0.54, z: -1.22, front: true },
      { x: 0.68, y: 0.54, z: -1.22, front: true },
      { x: -0.68, y: 0.54, z: 1.18, front: false },
      { x: 0.68, y: 0.54, z: 1.18, front: false },
    ];

    this.wheelSettingsList = [];
    for (const wc of wheelConfigs) {
      const ws = new Jolt.WheelSettingsWV();
      ws.mPosition = new Jolt.Vec3(wc.x, wc.y, wc.z);
      ws.mSuspensionDirection = new Jolt.Vec3(0, -1, 0);
      ws.mSteeringAxis = new Jolt.Vec3(0, 1, 0);
      ws.mWheelUp = new Jolt.Vec3(0, 1, 0);
      ws.mWheelForward = new Jolt.Vec3(0, 0, -1);
      ws.mSuspensionMinLength = 0.12;
      ws.mSuspensionMaxLength = 0.31;
      ws.mSuspensionPreloadLength = 0.0;
      ws.mSuspensionSpring.mMode = Jolt.ESpringMode_FrequencyAndDamping;
      ws.mSuspensionSpring.mFrequency = wc.front ? 1.95 : 1.85;
      ws.mSuspensionSpring.mDamping = wc.front ? 0.68 : 0.66;
      ws.mRadius = 0.295;
      ws.mWidth = 0.195;
      ws.mInertia = 0.85;
      ws.mAngularDamping = 0.15;
      ws.mMaxSteerAngle = wc.front ? (42 * Math.PI) / 180 : 0.0;
      ws.mMaxBrakeTorque = wc.front ? 2200.0 : 1100.0;
      ws.mMaxHandBrakeTorque = wc.front ? 0.0 : 4200.0;

      // Authentic Touge FR Tire Friction Curves (Jolt longitudinal: slip ratio 0..1; lateral: slip angle in DEGREES!)
      // Pure rear lateral grip >= front ensures rock-solid high-speed stability (no snap-spin at 100 km/h!),
      // while Kamm friction circle + 3D weight transfer break the rear loose crisply on throttle/handbrake/trail-braking!
      ws.mLongitudinalFriction.Clear();
      ws.mLongitudinalFriction.AddPoint(0.0, 0.0);
      ws.mLongitudinalFriction.AddPoint(0.06, wc.front ? 1.24 : 1.18);
      ws.mLongitudinalFriction.AddPoint(0.22, wc.front ? 1.06 : 0.96);
      ws.mLongitudinalFriction.AddPoint(1.0, wc.front ? 0.95 : 0.84);

      ws.mLateralFriction.Clear();
      if (wc.front) {
        ws.mLateralFriction.AddPoint(0.0, 0.0);
        ws.mLateralFriction.AddPoint(5.5, 1.18);
        ws.mLateralFriction.AddPoint(14.0, 1.11);
        ws.mLateralFriction.AddPoint(28.0, 0.98);
        ws.mLateralFriction.AddPoint(60.0, 0.88);
      } else {
        ws.mLateralFriction.AddPoint(0.0, 0.0);
        ws.mLateralFriction.AddPoint(5.5, 1.24);
        ws.mLateralFriction.AddPoint(13.0, 1.12);
        ws.mLateralFriction.AddPoint(26.0, 0.98);
        ws.mLateralFriction.AddPoint(55.0, 0.88);
      }

      vehicleSettings.mWheels.push_back(ws);
      this.wheelSettingsList.push(ws);
    }

    // Real Front & Rear Anti-Roll Bars!
    const arbF = new Jolt.VehicleAntiRollBar();
    arbF.mLeftWheel = 0;
    arbF.mRightWheel = 1;
    arbF.mStiffness = 2200.0;
    vehicleSettings.mAntiRollBars.push_back(arbF);

    const arbR = new Jolt.VehicleAntiRollBar();
    arbR.mLeftWheel = 2;
    arbR.mRightWheel = 3;
    arbR.mStiffness = 1900.0;
    vehicleSettings.mAntiRollBars.push_back(arbR);

    // WheeledVehicleControllerSettings: Authentic AE86 4A-GE FR Drivetrain + 2-Way LSD!
    const controllerSettings = new Jolt.WheeledVehicleControllerSettings();

    // 4A-GE Engine settings (authentic tuned 16V Touge 4A-GE: planted on straights, breaks rear loose cleanly in corners!)
    controllerSettings.mEngine.mMinRPM = this.engineSpec.idleRpm;
    controllerSettings.mEngine.mMaxRPM = this.engineSpec.limiterRpm;
    controllerSettings.mEngine.mMaxTorque = 248.0;
    controllerSettings.mEngine.mInertia = 0.28;
    controllerSettings.mEngine.mAngularDamping = 0.25;
    controllerSettings.mEngine.mNormalizedTorque.Clear();
    controllerSettings.mEngine.mNormalizedTorque.AddPoint(0.0, 0.65);
    controllerSettings.mEngine.mNormalizedTorque.AddPoint(0.35, 0.85);
    controllerSettings.mEngine.mNormalizedTorque.AddPoint(0.72, 1.0);
    controllerSettings.mEngine.mNormalizedTorque.AddPoint(0.95, 0.92);
    controllerSettings.mEngine.mNormalizedTorque.AddPoint(1.0, 0.6);

    // Toyota T50 5-Speed Gearbox
    controllerSettings.mTransmission.mMode = Jolt.ETransmissionMode_Auto;
    controllerSettings.mTransmission.mGearRatios.clear();
    for (const r of this.spec.forwardGears) {
      controllerSettings.mTransmission.mGearRatios.push_back(r);
    }
    controllerSettings.mTransmission.mReverseGearRatios.clear();
    controllerSettings.mTransmission.mReverseGearRatios.push_back(this.spec.reverseGear);
    controllerSettings.mTransmission.mSwitchTime = 0.08;
    controllerSettings.mTransmission.mClutchReleaseTime = 0.06;
    controllerSettings.mTransmission.mSwitchLatency = 0.15;
    controllerSettings.mTransmission.mShiftUpRPM = 7200.0;
    controllerSettings.mTransmission.mShiftDownRPM = 3000.0;
    controllerSettings.mTransmission.mClutchStrength = 28.0;

    // Rear-Wheel-Drive Differential with Tight 2-Way Mechanical LSD (mLimitedSlipRatio = 1.25)!
    const diff = new Jolt.VehicleDifferentialSettings();
    diff.mLeftWheel = 2;  // RL
    diff.mRightWheel = 3; // RR
    diff.mDifferentialRatio = 4.3;
    diff.mLeftRightSplit = 0.5;
    diff.mLimitedSlipRatio = 1.25; // Tight 2-way drift LSD!
    diff.mEngineTorqueRatio = 1.0;
    controllerSettings.mDifferentials.push_back(diff);
    controllerSettings.mDifferentialLimitedSlipRatio = 1.25;

    vehicleSettings.mController = controllerSettings;

    // Create VehicleConstraint with smooth CastSphere wheel tester (tire-radius sphere glides seamlessly over 0.5m road mesh AND drops into gutters!)
    const vehicleConstraint = new Jolt.VehicleConstraint(carBody, vehicleSettings);
    const sphereUp = new Jolt.Vec3(0, 1, 0);
    const tester = new Jolt.VehicleCollisionTesterCastSphere(
      LAYER_MOVING,
      0.295,
      sphereUp,
      (60 * Math.PI) / 180
    );
    Jolt.destroy(sphereUp);
    vehicleConstraint.SetVehicleCollisionTester(tester);

    this.physicsSystem.AddConstraint(vehicleConstraint);
    const stepListener = new Jolt.VehicleConstraintStepListener(vehicleConstraint);
    this.physicsSystem.AddStepListener(stepListener);

    const controller = Jolt.castObject(vehicleConstraint.GetController(), Jolt.WheeledVehicleController);

    // Real Kamm Friction Circle (Combined Longitudinal + Lateral Slip) directly inside Jolt's C++ solver!
    // Without this, Jolt's default friction box gives 100% lateral grip even at 100% handbrake lockup or wheelspin.
    const tireCallbacks = new Jolt.WheeledVehicleControllerCallbacksJS();
    tireCallbacks.OnTireMaxImpulseCallback = (
      wheelIndex: number,
      outResultPtr: number,
      inSuspensionImpulse: number,
      inLongitudinalFriction: number,
      inLateralFriction: number,
      inLongitudinalSlip: number,
      inLateralSlip: number,
      _inDeltaTime: number
    ) => {
      const res = Jolt.wrapPointer(outResultPtr, Jolt.TireMaxImpulseCallbackResult);
      const absKappa = Math.abs(inLongitudinalSlip);
      const absAlpha = Math.abs(inLateralSlip); // radians
      const isRear = wheelIndex >= 2;

      // Kamm circle with realistic 0.12 peak-traction deadzone:
      // Normal full-throttle acceleration stays 100% planted (no straight-line fishtailing!),
      // while wheelspin (>0.12) or handbrake lockup (1.0) progressively releases rear lateral grip for smooth FR drifts!
      const excessKappa = Math.max(0, absKappa - 0.10);
      const kammKappaRef = isRear ? 0.13 : 0.42;
      const latScale = Math.max(isRear ? 0.26 : 0.40, 1.0 / Math.hypot(1.0, excessKappa / kammKappaRef));
      // Large slip angles also modestly trade off longitudinal traction
      const longScale = Math.max(0.55, 1.0 / Math.hypot(1.0, absAlpha / 0.55));

      res.mLongitudinalImpulse = inLongitudinalFriction * longScale * inSuspensionImpulse;
      res.mLateralImpulse = inLateralFriction * latScale * inSuspensionImpulse;
    };
    tireCallbacks.SetWheeledVehicleController(controller);

    Jolt.destroy(vehicleSettings);

    return { body: carBody, constraint: vehicleConstraint, stepListener, tireCallbacks, controller };
  }

  public setEngineSpec(id: EngineSpecId) {
    this.engineSpec = ENGINE_SPECS[id];
    const eng = this.controller.GetEngine();
    const trans = this.controller.GetTransmission();
    if (id === 'group-a-20v') {
      eng.mMinRPM = 1350;
      eng.mMaxRPM = 11200;
      eng.mMaxTorque = 315.0;
      trans.mShiftUpRPM = 10200;
      trans.mShiftDownRPM = 4800;
    } else {
      eng.mMinRPM = 1000;
      eng.mMaxRPM = 8000;
      eng.mMaxTorque = 248.0;
      trans.mShiftUpRPM = 7100;
      trans.mShiftDownRPM = 3200;
    }
  }

  public setTransmissionMode(mode: TransmissionMode) {
    this.transmissionMode = mode;
    const trans = this.controller.GetTransmission();
    trans.mMode =
      mode === 'manual' ? this.Jolt.ETransmissionMode_Manual : this.Jolt.ETransmissionMode_Auto;
  }

  public shiftUp() {
    const trans = this.controller.GetTransmission();
    const cur = trans.GetCurrentGear();
    if (cur < this.spec.forwardGears.length) {
      trans.Set(cur === -1 ? 1 : cur + 1, 1.0);
    }
  }

  public shiftDown() {
    const trans = this.controller.GetTransmission();
    const cur = trans.GetCurrentGear();
    if (cur > 1) {
      trans.Set(cur - 1, 1.0);
      if (this.rpm > this.engineSpec.redlineRpm * 0.6) {
        this.backfirePulse = 1.0;
      }
    } else if (cur === 1 && Math.hypot(this.vx, this.vz) < 2.5) {
      trans.Set(-1, 1.0);
    }
  }

  public dispose() {
    const Jolt = this.Jolt;
    this.physicsSystem.RemoveStepListener(this.stepListener);
    this.physicsSystem.RemoveConstraint(this.vehicleConstraint);
    Jolt.destroy(this.tireCallbacks);
    Jolt.destroy(this.stepListener);
    Jolt.destroy(this.joltInterface);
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
    const Jolt = this.Jolt;
    const p = this.track.sampleAtS(s);
    const yaw = -Math.atan2(p.fx, -p.fz);

    const pos = new Jolt.RVec3(p.centerX, p.elevationY + 0.12, p.centerZ);
    const axisY = new Jolt.Vec3(0, 1, 0);
    const rot = Jolt.Quat.prototype.sRotation(axisY, yaw);
    const zero = new Jolt.Vec3(0, 0, 0);

    this.bodyInterface.SetPositionAndRotation(
      this.carBody.GetID(),
      pos,
      rot,
      Jolt.EActivation_Activate
    );
    this.bodyInterface.SetLinearAndAngularVelocity(this.carBody.GetID(), zero, zero);

    const trans = this.controller.GetTransmission();
    trans.Set(1, 1.0);
    this.controller.GetEngine().SetCurrentRPM(this.engineSpec.idleRpm);
    this.controller.SetDriverInput(0, 0, 0, 0);

    Jolt.destroy(pos);
    Jolt.destroy(axisY);
    Jolt.destroy(zero);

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
    this.handbrakeHoldTimer = 0;
    this.trackProj = p;
    this.trackHintIdx = p.index;

    // Settle car cleanly onto suspension over a few silent sub-steps
    for (let i = 0; i < 36; i++) {
      this.joltInterface.Step(JoltDriftCar.FIXED_DT, 1);
    }
    this.syncStateFromJolt(JoltDriftCar.FIXED_DT);
  }

  public setWorldVelocity(vx: number, vy: number, vz: number) {
    const Jolt = this.Jolt;
    const v = new Jolt.Vec3(vx, vy, vz);
    this.bodyInterface.SetLinearVelocity(this.carBody.GetID(), v);
    Jolt.destroy(v);
    this.vx = vx;
    this.vy = vy;
    this.vz = vz;
    // Match wheel angular speed & gear to velocity so tests start smoothly rolling
    const speed = Math.hypot(vx, vz);
    const wheelOmega = speed / 0.295;
    for (let i = 0; i < 4; i++) {
      this.vehicleConstraint.GetWheel(i).SetAngularVelocity(wheelOmega);
    }
    const targetGear = speed > 22 ? 3 : speed > 13 ? 2 : 1;
    this.controller.GetTransmission().Set(targetGear, 1.0);
    this.controller.GetEngine().SetCurrentRPM(
      Math.max(
        2500,
        Math.min(
          this.engineSpec.redlineRpm * 0.85,
          ((wheelOmega * 30) / Math.PI) * this.spec.forwardGears[targetGear - 1] * 4.3
        )
      )
    );
  }

  public setWorldPose(x: number, y: number, z: number, yaw: number, vx = 0, vz = 0) {
    const Jolt = this.Jolt;
    const pos = new Jolt.RVec3(x, y, z);
    const axisY = new Jolt.Vec3(0, 1, 0);
    const rot = Jolt.Quat.prototype.sRotation(axisY, yaw);
    const zero = new Jolt.Vec3(0, 0, 0);
    this.bodyInterface.SetPositionAndRotation(this.carBody.GetID(), pos, rot, Jolt.EActivation_Activate);
    this.bodyInterface.SetLinearAndAngularVelocity(this.carBody.GetID(), zero, zero);
    Jolt.destroy(pos);
    Jolt.destroy(axisY);
    Jolt.destroy(zero);
    for (let i = 0; i < 20; i++) {
      this.joltInterface.Step(JoltDriftCar.FIXED_DT, 1);
    }
    this.setWorldVelocity(vx, 0, vz);
    this.syncStateFromJolt(JoltDriftCar.FIXED_DT);
  }

  public update(frameDt: number, input: ControlInput) {
    const clampedDt = Math.min(0.05, Math.max(0.001, frameDt));
    // Synchronized sub-stepping (exact frameDt split into <= 1/120s Jolt steps):
    // eliminates 60Hz/120Hz accumulator step-count aliasing so camera & car never judder!
    const subSteps = Math.max(1, Math.min(4, Math.ceil(clampedDt / JoltDriftCar.FIXED_DT)));
    const subDt = clampedDt / subSteps;

    this.backfirePulse = Math.max(0, this.backfirePulse - clampedDt * 4.5);
    this.guardrailImpact = Math.max(0, this.guardrailImpact - clampedDt * 5.0);

    for (let i = 0; i < subSteps; i++) {
      this.step(subDt, input);
    }
  }

  public step(dt: number, rawInput: ControlInput) {
    const throttle = Math.max(0, Math.min(1, rawInput.throttle));
    const brake = Math.max(0, Math.min(1, rawInput.brake));
    const handbrake = Math.max(0, Math.min(1, rawInput.handbrake));
    const clutch = Math.max(0, Math.min(1, rawInput.clutch));
    const rawSteer = Math.max(-1, Math.min(1, rawInput.steer));

    // Keep Jolt rigid body awake whenever driving
    if (throttle > 0.01 || brake > 0.01 || Math.abs(rawSteer) > 0.01 || handbrake > 0.01) {
      this.bodyInterface.ActivateBody(this.carBody.GetID());
    }

    // Current speed & drift slip angle beta for smooth keyboard steering + optional SAT counter-steer
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const vFwd = this.vx * fwdX + this.vz * fwdZ;
    const vRight = this.vx * rightX + this.vz * rightZ;
    const speed = Math.hypot(this.vx, this.vz);
    const beta = speed > 2.2 ? Math.atan2(vRight, Math.max(1.5, Math.abs(vFwd))) : 0;

    // Backfire on abrupt high-RPM throttle lift
    if (this.prevThrottle > 0.72 && throttle < 0.15 && this.rpm > this.engineSpec.redlineRpm * 0.65) {
      this.backfirePulse = 1.0;
    }
    this.prevThrottle = throttle;
    this.lastBrake = brake;
    this.lastHandbrake = handbrake;
    this.lastClutch = clutch;

    // 1. Smooth progressive steering filter (keeps keyboard smooth at 100+ km/h!)
    const steerRate = Math.abs(rawSteer) > 0.05 ? 6.5 : 10.5;
    this.steerInputFiltered = expDecay(this.steerInputFiltered, rawSteer, steerRate, dt);

    // Speed-sensitive steering range so keyboard arrows stay smooth at high speed,
    // while progressively unlocking full 42° counter-steer lock during real drifts (> 13°)!
    const baseSpeedFactor = 0.26 + 0.74 / (1.0 + (speed / 16.0) * (speed / 16.0));
    const isCounterSteering = Math.abs(beta) > 0.22 && this.steerInputFiltered * beta > 0;
    const csBlend = isCounterSteering ? Math.min(1, (Math.abs(beta) - 0.22) / 0.28) : 0;
    const speedFactor = baseSpeedFactor + (Math.max(baseSpeedFactor, 0.90) - baseSpeedFactor) * csBlend;
    let joltRightInput = this.steerInputFiltered * speedFactor;

    if (this.assistMode === 'sat-assist' && vFwd > 3.0) {
      // Gentle natural pneumatic-trail counter-steer assist for keyboard playability
      // (100% real Jolt tire forces — this simply turns the steering wheel like real caster torque!)
      const absBeta = Math.abs(beta);
      const satRamp = Math.max(0, Math.min(1, (absBeta - 0.08) / 0.20));
      const satSteer = (beta * 0.78 + this.yawRate * 0.09) / ((42 * Math.PI) / 180);
      joltRightInput = Math.max(-1, Math.min(1, joltRightInput + satSteer * 0.75 * satRamp * (1 - handbrake * 0.6)));
    }
    this.effectiveSteer = joltRightInput;

    // 2. Map throttle / brake / reverse / clutch kick into Jolt WheeledVehicleController!
    let joltForward = throttle;
    let joltBrake = brake;

    // In Auto mode, holding brake at standstill shifts smoothly into Reverse
    if (this.transmissionMode === 'auto' && brake > 0.2 && throttle < 0.05 && vFwd < 0.4) {
      joltForward = -brake;
      joltBrake = 0;
    }

    // Prevent Auto gearbox from falsely downshifting to 1st & disconnecting clutch while handbrake locks rear wheels
    // (or during the 0.35s spin-up immediately after releasing handbrake)!
    if (handbrake > 0.1 && speed > 5.0) {
      this.handbrakeHoldTimer = 0.35;
    } else if (this.handbrakeHoldTimer > 0) {
      this.handbrakeHoldTimer = Math.max(0, this.handbrakeHoldTimer - dt);
    }
    const trans = this.controller.GetTransmission();
    if (this.transmissionMode === 'auto') {
      if ((handbrake > 0.1 || this.handbrakeHoldTimer > 0) && speed > 5.0) {
        trans.mMode = this.Jolt.ETransmissionMode_Manual;
      } else {
        trans.mMode = this.Jolt.ETransmissionMode_Auto;
      }
    }

    // Clutch Kick (Shift): temporarily drop clutch friction so Jolt engine revs to redline,
    // then releasing Shift dumps full torque into the rear wheels via Jolt's 2-way LSD!
    if (clutch > 0.5) {
      trans.Set(trans.GetCurrentGear(), 0.05);
    } else if (trans.GetClutchFriction() < 0.9 && !trans.IsSwitchingGear()) {
      trans.Set(trans.GetCurrentGear(), 1.0);
    }

    // Jolt SetDriverInput(inForward, inRight, inBrake, inHandBrake)
    // Note: verified Jolt sign convention: +inRight steers RIGHT around +Y!
    this.controller.SetDriverInput(joltForward, joltRightInput, joltBrake, handbrake);

    // 3. Step Jolt C++ Physics World!
    this.joltInterface.Step(dt, 1);

    // 4. Sync 3D transform, 4 wheel telemetry, gutter detection, water cup & drift score from Jolt!
    this.syncStateFromJolt(dt);
  }

  private syncStateFromJolt(dt: number) {
    const Jolt = this.Jolt;
    const pos = this.carBody.GetPosition();
    const rot = this.carBody.GetRotation();
    const vel = this.carBody.GetLinearVelocity();
    const angVel = this.carBody.GetAngularVelocity();

    this.x = pos.GetX();
    this.y = pos.GetY();
    this.z = pos.GetZ();
    this.vx = vel.GetX();
    this.vy = vel.GetY();
    this.vz = vel.GetZ();
    this.qx = rot.GetX();
    this.qy = rot.GetY();
    this.qz = rot.GetZ();
    this.qw = rot.GetW();
    this.yawRate = angVel.GetY();

    // Extract clean YXZ Euler angles from Jolt quaternion for HUD & camera
    const { x: qx, y: qy, z: qz, w: qw } = { x: this.qx, y: this.qy, z: this.qz, w: this.qw };
    // Car forward vector = rot * (0, 0, -1)
    const fwdX = -2 * (qx * qz + qw * qy);
    const fwdY = -2 * (qy * qz - qw * qx);
    const fwdZ = -(1 - 2 * (qx * qx + qy * qy));
    // Car right vector = rot * (1, 0, 0)
    const rightX = 1 - 2 * (qy * qy + qz * qz);
    const rightY = 2 * (qx * qy + qw * qz);
    const rightZ = 2 * (qx * qz - qw * qy);

    this.yaw = Math.atan2(-fwdX, -fwdZ);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, fwdY)));
    this.roll = Math.asin(Math.max(-1, Math.min(1, -rightY)));

    const vFwd = this.vx * fwdX + this.vz * fwdZ;
    const vRight = this.vx * rightX + this.vz * rightZ;
    const speed = Math.hypot(this.vx, this.vz);

    // Track projection
    this.trackProj = this.track.project(this.x, this.z, this.trackHintIdx);
    this.trackHintIdx = this.trackProj.index;
    this.roadPitch = Math.atan(this.trackProj.grade);
    this.roadRoll = this.trackProj.bank;

    // Detect guardrail scrapes for audio/HUD feedback
    if (Math.abs(this.trackProj.lateralOffset) > this.track.data.guardrailOffset - 1.15 && speed > 2.5) {
      this.guardrailImpact = Math.max(this.guardrailImpact, Math.min(1.0, speed / 22));
    }

    // G-forces for HUD & Fujiwara Water Cup
    const rawLongG = ((vFwd - this.prevVFwd) / dt) / 9.81;
    const rawLatG = ((vRight - this.prevVRight) / dt - vFwd * this.yawRate) / 9.81;
    this.prevVFwd = vFwd;
    this.prevVRight = vRight;
    this.prevLongG = this.longG;
    this.prevLatG = this.latG;
    this.longG = expDecay(this.longG, Math.max(-2.5, Math.min(2.5, rawLongG)), 12, dt);
    this.latG = expDecay(this.latG, Math.max(-2.5, Math.min(2.5, rawLatG)), 12, dt);

    // Engine RPM & Gear straight from Jolt's VehicleEngine & VehicleTransmission!
    this.rpm = this.controller.GetEngine().GetCurrentRPM();
    const curGear = this.controller.GetTransmission().GetCurrentGear();
    if (curGear < this.prevGear && curGear >= 1 && speed > 12) {
      this.backfirePulse = 0.9;
    }
    this.prevGear = curGear;
    this.gear = curGear;

    // Sync 4 Jolt WheelWV states!
    let gutterWheelsCount = 0;
    const beta = speed > 2.0 ? Math.atan2(vRight, Math.max(1.2, Math.abs(vFwd))) : 0;
    this.driftAngleDeg = speed > 2.5 ? (beta * 180) / Math.PI : 0;

    for (let i = 0; i < 4; i++) {
      const wState = this.wheels[i];
      const jWheel = Jolt.castObject(this.vehicleConstraint.GetWheel(i), Jolt.WheelWV);
      const hasContact = jWheel.HasContact();

      // Jolt GetSteerAngle is CCW around +Y (+ = left); our WheelState convention is + = right
      wState.steerAngle = -jWheel.GetSteerAngle();
      wState.spinAngle = jWheel.GetRotationAngle();
      wState.omega = jWheel.GetAngularVelocity();

      const suspLen = jWheel.GetSuspensionLength();
      wState.compression = Math.max(0, 0.31 - suspLen);
      this.wheelLocalY[i] = 0.54 - suspLen;
      // Real vertical tire load Fz directly from Jolt's suspension constraint impulse (lambda / dt)!
      wState.loadFz = hasContact ? Math.max(0, jWheel.GetSuspensionLambda() / dt) : 0;
      wState.fx = hasContact ? jWheel.GetLongitudinalLambda() / dt : 0;
      wState.fy = hasContact ? jWheel.GetLateralLambda() / dt : 0;
      wState.slipRatio = jWheel.mLongitudinalSlip;
      // Jolt WheelWV.mLateralSlip is in RADIANS!
      wState.slipAngle = jWheel.mLateralSlip;
      wState.muEffective = jWheel.mCombinedLateralFriction;

      const alongFwd = -wState.localZ;
      const hubX = this.x + rightX * wState.localX + fwdX * alongFwd;
      const hubZ = this.z + rightZ * wState.localX + fwdZ * alongFwd;
      if (hasContact) {
        const cp = jWheel.GetContactPosition();
        wState.worldX = cp.GetX();
        wState.worldY = cp.GetY() + 0.295;
        wState.worldZ = cp.GetZ();
      } else {
        wState.worldX = hubX;
        wState.worldY = this.y - 0.3;
        wState.worldZ = hubZ;
      }

      // Query Akina track gutter zone at both Jolt contact patch AND wheel hub (catches gutter sidewall hooking!)
      const surf = this.track.queryWheelSurface(wState.worldX, wState.worldZ, this.trackHintIdx);
      const hubSurf = this.track.queryWheelSurface(hubX, hubZ, this.trackHintIdx);
      wState.surface = hubSurf.inGutter ? 'gutter' : surf.surface;
      wState.inGutter = hasContact && (surf.inGutter || hubSurf.inGutter);
      wState.gutterForce = wState.inGutter ? Math.abs(wState.fy) : 0;
      if (wState.inGutter) gutterWheelsCount++;

      // Tire smoke & skid intensity straight from Jolt's real longitudinal & lateral wheel slip!
      const slipDeg = (Math.abs(jWheel.mLateralSlip) * 180) / Math.PI;
      const longSlip = Math.abs(jWheel.mLongitudinalSlip);
      const rawSkid =
        hasContact && speed > 3.0
          ? Math.min(1, Math.max(0, (slipDeg - 7.5) / 22.0) + Math.max(0, (longSlip - 0.14) / 0.45))
          : 0;
      wState.skidIntensity = rawSkid;

      const heatRate = rawSkid * 11.0;
      const coolRate = (wState.tireTemp - 48) * (0.05 + speed * 0.002);
      wState.tireTemp = Math.max(38, Math.min(125, wState.tireTemp + (heatRate - coolRate) * dt));
    }

    this.isGutterHooked = gutterWheelsCount > 0 && speed > 5.0;

    // Fujiwara Water Cup Slosh Physics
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

    // Timing & Drift Scoring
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
        this.driftScore += Math.round(this.currentCombo * this.comboMultiplier);
        this.currentCombo = 0;
      }
    }

    const absDrift = Math.abs(this.driftAngleDeg);
    const speedKmh = speed * 3.6;
    const rearSkidding = this.wheels[2].skidIntensity > 0.15 || this.wheels[3].skidIntensity > 0.15;
    this.isDrifting = absDrift > 10.0 && speedKmh > 18.0 && (rearSkidding || absDrift > 15.0);

    if (this.isDrifting) {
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
      Math.min(
        100,
        ((this.trackProj.s - this.track.data.startS) / (this.track.data.finishS - this.track.data.startS)) * 100
      )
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
