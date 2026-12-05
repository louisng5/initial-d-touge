import { TireSpec } from './types';

export interface TireForceResult {
  fx: number;        // Longitudinal force (N), + forward
  fy: number;        // Lateral force (N), + right (opposing positive right slip)
  sat: number;       // Self-aligning torque (Nm)
  muEff: number;     // Effective friction coefficient after load sensitivity & temp
  slipTotal: number; // Combined normalized slip magnitude (0..inf)
}

/**
 * Core Pacejka Magic Formula (normalized to peak = D).
 */
export function pacejkaMagic(x: number, B: number, C: number, D: number, E: number): number {
  const bx = B * x;
  return D * Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/**
 * Compute tire temperature grip modifier (cold tires slightly slipperier, warm ideal ~75-95C,
 * slightly overheated >115C drops off gently).
 */
export function tireTempGripFactor(tempC: number): number {
  if (tempC < 65) {
    return 0.92 + 0.08 * Math.max(0, (tempC - 25) / 40);
  }
  if (tempC <= 102) {
    return 1.0;
  }
  return Math.max(0.84, 1.0 - (tempC - 102) * 0.005);
}

/**
 * Combined-slip Pacejka Magic Formula with Kamm's Friction Circle and vertical load sensitivity.
 *
 * Sign conventions in wheel local contact frame:
 *  - `slipRatio` > 0 when wheel spins faster than ground (driving force -> +fx)
 *  - `slipRatio` < 0 under braking (braking force -> -fx)
 *  - `slipAngle` = atan2(v_lat, |v_long|): positive when wheel hub moves to the RIGHT relative to
 *    where the tire points -> tire pushes LEFT (-fy) to resist sliding right!
 */
export function computeCombinedTireForces(
  fz: number,
  slipRatio: number,
  slipAngle: number,
  surfaceMu: number,
  tireTemp: number,
  spec: TireSpec
): TireForceResult {
  if (fz <= 1.0) {
    return { fx: 0, fy: 0, sat: 0, muEff: 0, slipTotal: 0 };
  }

  // Nonlinear tire load sensitivity: heavier vertical load slightly lowers peak friction coeff
  const loadRatio = Math.max(0.15, Math.min(3.0, fz / spec.fzNominal));
  const loadFactor = Math.pow(loadRatio, -spec.loadSensitivity);
  const tempFactor = tireTempGripFactor(tireTemp);
  const muScale = surfaceMu * loadFactor * tempFactor;

  // Clamp extreme numerical slips
  const kappa = Math.max(-2.5, Math.min(2.5, slipRatio));
  const alpha = Math.max(-1.45, Math.min(1.45, slipAngle));

  // Asymmetric Kamm's friction ellipse:
  // - Under braking/handbrake (kappa < 0): tighter ellipse breaks rear lateral grip crisply to initiate drifts
  // - Under throttle (kappa >= 0): generous ellipse keeps strong cornering bite + forward drive thrust
  //   so powering through a drift carves cleanly INTO the turn instead of plowing straight!
  const kappaPeak = kappa < 0 ? 0.14 : 0.24;
  const alphaPeak = 0.16; // ~9.2 degrees peak lateral grip

  const sx = (kappa / kappaPeak) * (kappa < 0 ? 0.95 : 0.68);
  const sy = Math.tan(alpha) / Math.tan(alphaPeak);
  const sMag = Math.hypot(sx, sy);

  if (sMag < 1e-6) {
    return { fx: 0, fy: 0, sat: 0, muEff: spec.Dy * muScale, slipTotal: 0 };
  }

  // Effective combined slip scalars projected along longitudinal and lateral axes
  const kappaComb = Math.min(0.85, sMag * kappaPeak);
  const alphaComb = Math.atan(sMag * Math.tan(alphaPeak));

  const fxPure = pacejkaMagic(kappaComb, spec.Bx, spec.Cx, spec.Dx * muScale * fz, spec.Ex);
  const fyPure = pacejkaMagic(alphaComb, spec.By, spec.Cy, spec.Dy * muScale * fz, spec.Ey);

  // Friction circle partitioning (Kamm's circle):
  // Keep longitudinal & lateral forces physically coupled while avoiding total lateral collapse
  // during moderate drift wheelspin so the car carves the corner cleanly!
  const fx = (sx / sMag) * fxPure;
  const fy = -(sy / sMag) * fyPure; // Opposes lateral velocity

  // Realistic pneumatic trail collapses at high slip angles -> authentic counter-steer feel!
  const absAlpha = Math.abs(alpha);
  const trailDecay = Math.exp(-absAlpha * 2.4) * Math.cos(Math.min(Math.PI * 0.48, absAlpha * 1.15));
  const sat = -spec.pneumaticTrail * trailDecay * fy;

  return {
    fx,
    fy,
    sat,
    muEff: spec.Dy * muScale,
    slipTotal: sMag,
  };
}
