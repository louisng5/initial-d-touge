export type WheelId = 'FL' | 'FR' | 'RL' | 'RR';

export type AssistMode = 'sat-assist' | 'sim';
export type EngineSpecId = 'stock-4age' | 'group-a-20v';
export type TransmissionMode = 'auto' | 'manual';
export type GameMode = 'touge-attack' | 'drift-attack' | 'tofu-cup';

export interface ControlInput {
  throttle: number;   // 0..1
  brake: number;      // 0..1
  steer: number;      // -1 (left) .. +1 (right)
  handbrake: number;  // 0..1
  clutch: number;     // 0..1 (1 = disengaged / clutch pressed)
}

export interface TireSpec {
  radius: number;         // m
  width: number;          // m
  inertia: number;        // kg*m^2
  fzNominal: number;      // N (reference vertical load per tire)
  loadSensitivity: number;// friction drop exponent with load
  // Pacejka longitudinal
  Bx: number;
  Cx: number;
  Dx: number;
  Ex: number;
  // Pacejka lateral
  By: number;
  Cy: number;
  Dy: number;
  Ey: number;
  relaxationLength: number; // m
  pneumaticTrail: number;   // m (for Self-Aligning Torque)
  rollingResistance: number;
}

export interface EngineSpec {
  id: EngineSpecId;
  label: string;
  idleRpm: number;
  redlineRpm: number;
  limiterRpm: number;
  flywheelInertia: number; // kg*m^2
  engineBrakingNm: number;
  // [rpm, torqueNm] curve points
  torqueCurve: [number, number][];
}

export interface CarSpec {
  name: string;
  mass: number;            // kg
  cgHeight: number;        // m
  wheelbase: number;       // m
  frontAxleZ: number;      // m forward of CG (+Z local forward or -Z Three.js)
  rearAxleZ: number;       // m behind CG
  halfTrack: number;       // m
  Iz: number;              // yaw moment of inertia (kg*m^2)
  Iy: number;              // pitch inertia (kg*m^2)
  Ix: number;              // roll inertia (kg*m^2)
  // Suspension
  springFront: number;     // N/m
  springRear: number;      // N/m
  damperBumpF: number;     // N*s/m
  damperReboundF: number;  // N*s/m
  damperBumpR: number;     // N*s/m
  damperReboundR: number;  // N*s/m
  arbFront: number;        // N/m
  arbRear: number;         // N/m
  suspRestLength: number;  // m
  suspMaxTravel: number;   // m
  // Steering & Brakes
  maxSteerRad: number;     // rad
  ackermannFactor: number;
  maxBrakeTorqueF: number; // Nm per front wheel
  maxBrakeTorqueR: number; // Nm per rear wheel
  handbrakeTorque: number; // Nm per rear wheel
  // Drivetrain
  gearRatios: number[];    // [R, N, 1, 2, 3, 4, 5] -> stored as 1..5 in forwardGears
  forwardGears: number[];
  reverseGear: number;
  finalDrive: number;
  drivetrainEff: number;
  clutchMaxTorque: number; // Nm
  lsdLockAccel: number;    // 0..1 (2-way LSD accel lock)
  lsdLockDecel: number;    // 0..1 (2-way LSD decel lock)
  lsdPreloadNm: number;
  // Aero
  dragCoeffArea: number;   // Cd * A (m^2)
  downforceCoeff: number;  // Cl * A (m^2)
  // Tires
  frontTire: TireSpec;
  rearTire: TireSpec;
}

export interface WheelState {
  id: WheelId;
  isFront: boolean;
  isRight: boolean;
  localX: number;         // +right, -left
  localZ: number;         // -forward, +rear (Three.js local space!)
  steerAngle: number;     // rad (+ = turn right, - = turn left)
  spinAngle: number;      // rad (visual rotation)
  omega: number;          // rad/s (angular velocity)
  compression: number;    // m (0..maxTravel)
  compressionVel: number; // m/s
  loadFz: number;         // N (vertical contact force)
  slipRatio: number;      // longitudinal slip kappa
  slipAngle: number;      // lateral slip angle alpha (rad)
  fx: number;             // N (wheel local longitudinal force)
  fy: number;             // N (wheel local lateral force)
  sat: number;            // Nm (self-aligning torque)
  muEffective: number;
  inGutter: boolean;
  gutterForce: number;    // N (lateral sidewall hook force)
  surface: 'asphalt' | 'gutter' | 'shoulder';
  tireTemp: number;       // C (35..125)
  skidIntensity: number;  // 0..1 (for smoke, skidmarks & audio)
  worldX: number;
  worldY: number;
  worldZ: number;
}

export interface WaterCupState {
  tiltX: number;     // lateral slosh (-1..1)
  tiltZ: number;     // longitudinal slosh (-1..1)
  velX: number;
  velZ: number;
  waterLevel: number;// 0..100 %
  spilling: boolean;
}

export interface TrackPoint {
  s: number;
  x: number;
  y: number;
  z: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  heading: number;
  kappa: number;
  grade: number;
  bank: number;
  gutter: number; // -1 left, +1 right, 0 none
  section: string;
  isHairpin: boolean;
}

export interface TrackLamp {
  x: number;
  y: number;
  z: number;
  is_hairpin: boolean;
}

export interface TrackData {
  name: string;
  totalLength: number;
  roadHalfWidth: number;
  gutterWidth: number;
  gutterDepth: number;
  guardrailOffset: number;
  startS: number;
  finishS: number;
  lamps: TrackLamp[];
  points: TrackPoint[];
}

export interface TrackProjection {
  index: number;
  s: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  lateralOffset: number; // +right, -left
  elevationY: number;
  grade: number;
  bank: number;
  kappa: number;
  gutter: number;        // -1 left, +1 right, 0 none
  section: string;
  isHairpin: boolean;
}

export const ENGINE_SPECS: Record<EngineSpecId, EngineSpec> = {
  'stock-4age': {
    id: 'stock-4age',
    label: '4A-GE 16V (7,800 RPM)',
    idleRpm: 950,
    redlineRpm: 7700,
    limiterRpm: 8000,
    flywheelInertia: 0.21,
    engineBrakingNm: 38,
    // Authentic tuned Touge 4A-GE 16V (~155 hp, crisp mid-high pull for drifting)
    torqueCurve: [
      [900, 92],
      [1800, 118],
      [3000, 138],
      [4200, 152],
      [5400, 165],
      [6400, 168],
      [7200, 160],
      [7800, 142],
      [8200, 80],
    ],
  },
  'group-a-20v': {
    id: 'group-a-20v',
    label: '4A-GE 20V Group A (11,000 RPM)',
    idleRpm: 1400,
    redlineRpm: 10800,
    limiterRpm: 11200,
    flywheelInertia: 0.16,
    engineBrakingNm: 48,
    // Takumi's legendary TRD Group A 11,000 RPM Silvertop/Formula Atlantic 4A-GE (~240 hp!)
    torqueCurve: [
      [1200, 95],
      [2500, 120],
      [4000, 145],
      [6000, 178],
      [7500, 198],
      [9000, 206],
      [10200, 196],
      [10900, 176],
      [11400, 85],
    ],
  },
};

export const AE86_SPEC: CarSpec = {
  name: 'Toyota Sprinter Trueno GT-Apex (AE86)',
  mass: 940,
  cgHeight: 0.41,
  wheelbase: 2.40,
  frontAxleZ: 1.16,
  rearAxleZ: 1.24,
  halfTrack: 0.72,
  Iz: 1480,
  Iy: 1460,
  Ix: 360,
  springFront: 34000,
  springRear: 27500,
  damperBumpF: 3600,
  damperReboundF: 4400,
  damperBumpR: 3000,
  damperReboundR: 3800,
  arbFront: 16500,
  arbRear: 12500,
  suspRestLength: 0.24,
  suspMaxTravel: 0.14,
  maxSteerRad: (45 * Math.PI) / 180, // Touge drift knuckles
  ackermannFactor: 0.28,
  maxBrakeTorqueF: 1450,
  maxBrakeTorqueR: 720,
  handbrakeTorque: 1750,
  gearRatios: [-3.484, 0, 3.587, 2.022, 1.384, 1.0, 0.861],
  forwardGears: [3.587, 2.022, 1.384, 1.0, 0.861],
  reverseGear: -3.484,
  finalDrive: 4.3,
  drivetrainEff: 0.9,
  clutchMaxTorque: 340,
  lsdLockAccel: 0.75,
  lsdLockDecel: 0.55,
  lsdPreloadNm: 45,
  dragCoeffArea: 0.68,
  downforceCoeff: 0.14,
  // Front touge tire: crisp cornering with slightly LOWER small-angle cornering stiffness
  // than rear (positive understeer gradient => rock-solid arrow-straight stability at 100+ km/h!)
  frontTire: {
    radius: 0.295,
    width: 0.195,
    inertia: 0.82,
    fzNominal: 2450,
    loadSensitivity: 0.10,
    Bx: 10.4,
    Cx: 1.50,
    Dx: 1.24,
    Ex: 0.40,
    By: 7.6,
    Cy: 1.28,
    Dy: 1.20,
    Ey: -0.40,
    relaxationLength: 0.14,
    pneumaticTrail: 0.038,
    rollingResistance: 0.014,
  },
  // Rear touge drift tire: HIGHER small-angle cornering stiffness than front (so letting go of arrows
  // naturally straightens the car!), while throttle/handbrake cleanly breaks rear grip for silky drifts!
  rearTire: {
    radius: 0.295,
    width: 0.195,
    inertia: 0.88,
    fzNominal: 2300,
    loadSensitivity: 0.10,
    Bx: 9.8,
    Cx: 1.48,
    Dx: 1.34,
    Ex: 0.42,
    By: 9.2,
    Cy: 1.34,
    Dy: 1.19,
    Ey: -0.22,
    relaxationLength: 0.16,
    pneumaticTrail: 0.032,
    rollingResistance: 0.014,
  },
};
