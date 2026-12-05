import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { computeCombinedTireForces } from './pacejka';
import { TougeTrack } from './track';
import { DriftCarPhysics } from './carPhysics';
import { AE86_SPEC, TrackData } from './types';

function loadAkinaTrack(): TougeTrack {
  const jsonPath = path.resolve(__dirname, '../../public/data/track_data.json');
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as TrackData;
  return new TougeTrack(raw);
}

describe('Pacejka Magic Formula Combined-Slip Tire Model', () => {
  it('peaks around 8-12 degrees slip angle and drops progressively for controllable drifting', () => {
    const fz = 2400;
    const f5 = Math.abs(computeCombinedTireForces(fz, 0, (5 * Math.PI) / 180, 1.0, 80, AE86_SPEC.rearTire).fy);
    const f10 = Math.abs(computeCombinedTireForces(fz, 0, (10 * Math.PI) / 180, 1.0, 80, AE86_SPEC.rearTire).fy);
    const f35 = Math.abs(computeCombinedTireForces(fz, 0, (35 * Math.PI) / 180, 1.0, 80, AE86_SPEC.rearTire).fy);

    expect(f10).toBeGreaterThan(f5);
    expect(f10).toBeGreaterThan(fz * 0.9);
    // Past peak, lateral force drops gradually (progressive breakaway, not cliff)
    expect(f35).toBeLessThan(f10);
    expect(f35).toBeGreaterThan(f10 * 0.55);
  });

  it('enforces Kamm friction circle: heavy braking or wheelspin reduces available lateral grip', () => {
    const fz = 2400;
    const alpha = (9 * Math.PI) / 180;
    const pureLat = computeCombinedTireForces(fz, 0.0, alpha, 1.0, 80, AE86_SPEC.rearTire);
    const underBrake = computeCombinedTireForces(fz, -0.45, alpha, 1.0, 80, AE86_SPEC.rearTire);
    const underSpin = computeCombinedTireForces(fz, 0.55, alpha, 1.0, 80, AE86_SPEC.rearTire);

    expect(Math.abs(underBrake.fy)).toBeLessThan(Math.abs(pureLat.fy) * 0.7);
    expect(underBrake.fx).toBeLessThan(-1000);
    expect(Math.abs(underSpin.fy)).toBeLessThan(Math.abs(pureLat.fy) * 0.7);
    expect(underSpin.fx).toBeGreaterThan(1000);
  });
});

describe('240Hz AE86 Touge Drifting Physics Engine', () => {
  it('accelerates cleanly downhill and transfers weight to front axle under braking', () => {
    const track = loadAkinaTrack();
    const car = new DriftCarPhysics(track);

    // Accelerate for 4.5 seconds downhill (realistic 155hp AE86 accelerates ~0-85+ km/h in 4.5s)
    for (let i = 0; i < 270; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
    }
    const accelTel = car.getTelemetry();
    expect(accelTel.speedKmh).toBeGreaterThan(75);
    expect(Number.isFinite(car.x) && Number.isFinite(car.y) && Number.isFinite(car.z)).toBe(true);

    // Hard brake -> longitudinal weight transfer loads front wheels > rear wheels
    for (let i = 0; i < 20; i++) {
      car.update(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: 0, clutch: 0 });
    }
    const frontLoad = car.wheels[0].loadFz + car.wheels[1].loadFz;
    const rearLoad = car.wheels[2].loadFz + car.wheels[3].loadFz;
    expect(frontLoad).toBeGreaterThan(rearLoad * 1.25);
    expect(car.pitch).toBeLessThan(0); // Nose dives under braking!
  });

  it('initiates a real high-angle drift with steer + handbrake + throttle and stays numerically stable', () => {
    const track = loadAkinaTrack();
    const car = new DriftCarPhysics(track);

    // Start on right edge at touge corner-entry speed (~68 km/h) so we have full road width (~9m)
    car.x = 3.2;
    car.vx = 0;
    car.vz = -19.0;
    car.gear = 2;
    car.rpm = 5600;
    for (const w of car.wheels) w.omega = 19.0 / AE86_SPEC.frontTire.radius;

    // Initiate left drift with steer + brief handbrake
    let peakDrift = 0;
    for (let i = 0; i < 16; i++) {
      car.update(1 / 60, { throttle: 0.4, brake: 0, steer: -0.95, handbrake: 1, clutch: 0 });
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }
    // Hold drift smoothly on throttle into the left corner (before crossing entire 9m road)
    for (let i = 0; i < 36; i++) {
      car.update(1 / 60, { throttle: 0.9, brake: 0, steer: -0.45, handbrake: 0, clutch: 0 });
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }

    expect(peakDrift).toBeGreaterThan(12);
    expect(peakDrift).toBeLessThan(58); // Smooth controllable drift, no runaway snap-spin!
    expect(Number.isFinite(car.x)).toBe(true);
    expect(Number.isFinite(car.yawRate)).toBe(true);
    expect(Number.isFinite(car.rpm)).toBe(true);
  });

  it('engages physical Gutter Hook lateral force when inside wheels drop into a Hairpin drainage gutter', () => {
    const track = loadAkinaTrack();
    // Find a left hairpin point with active left gutter (-1)
    const hairpinPt = track.points.find((p) => p.isHairpin && p.gutter === -1);
    expect(hairpinPt).toBeDefined();

    const car = new DriftCarPhysics(track);
    car.resetAtS(hairpinPt!.s);

    // Position left wheels directly into the left recessed drainage gutter (-4.9m lateral)
    const latOffset = -(track.data.roadHalfWidth + 0.22) + AE86_SPEC.halfTrack;
    car.x = hairpinPt!.x + hairpinPt!.rx * latOffset;
    car.z = hairpinPt!.z + hairpinPt!.rz * latOffset;
    // Give the car realistic hairpin cornering speed (~55 km/h)
    const speed = 15.5;
    car.vx = hairpinPt!.fx * speed;
    car.vz = hairpinPt!.fz * speed;

    car.update(1 / 60, { throttle: 0.7, brake: 0, steer: -0.7, handbrake: 0, clutch: 0 });

    const leftWheelsInGutter = car.wheels[0].inGutter || car.wheels[2].inGutter;
    const totalGutterForce = car.wheels.reduce((acc, w) => acc + w.gutterForce, 0);

    expect(leftWheelsInGutter).toBe(true);
    expect(totalGutterForce).toBeGreaterThan(500);
    expect(car.isGutterHooked).toBe(true);
  });

  it('supports Clutch Kick RPM spike', () => {
    const track = loadAkinaTrack();
    const car = new DriftCarPhysics(track);
    // Cruise in 2nd gear at moderate speed
    for (let i = 0; i < 100; i++) {
      car.update(1 / 60, { throttle: 0.7, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
    }
    const rpmBefore = car.rpm;
    // Press clutch + floor throttle -> RPM should spike rapidly!
    for (let i = 0; i < 15; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 1 });
    }
    expect(car.rpm).toBeGreaterThan(rpmBefore + 600);
  });

  it('uses quadratic speed-sensitive steering and cleanly returns to center on arrow release (drifter model)', () => {
    const track = loadAkinaTrack();
    const car = new DriftCarPhysics(track);
    // Test at 70 km/h where drifter's quadratic steerSpeedDecay keeps steering smooth & controlled
    car.vx = 0;
    car.vz = -19.5;

    // Brief 0.12s right arrow tap at 70 km/h should be smooth & controlled
    for (let i = 0; i < 7; i++) {
      car.update(1 / 60, { throttle: 0.5, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
    }
    const afterTap = car.effectiveSteer;
    expect(afterTap).toBeGreaterThan(0.05);
    expect(afterTap).toBeLessThan(0.32);

    // Hold right arrow to reach peak speed-limited steering lock
    for (let i = 0; i < 25; i++) {
      car.update(1 / 60, { throttle: 0.5, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
    }
    const peakSteer = car.steerInputFiltered;
    expect(peakSteer).toBeGreaterThan(0.8);

    // Release arrow: smoothly returns to dead center (~0.3s) and car tracks straight!
    for (let i = 0; i < 25; i++) {
      car.update(1 / 60, { throttle: 0.5, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
    }
    expect(Math.abs(car.steerInputFiltered)).toBeLessThan(0.05);
    expect(Math.abs(car.yawRate)).toBeLessThan(0.15);
  });

  it('curves car velocity vector strongly into the turn direction when drifting right (no plowing straight)', () => {
    const track = loadAkinaTrack();
    const car = new DriftCarPhysics(track);

    // Start at the left side of the road so we have full road width (~9m) to carve right cleanly
    car.x = -3.2;
    car.vx = 0;
    car.vz = -18.0; // 65 km/h entry speed
    for (const w of car.wheels) w.omega = 18.0 / AE86_SPEC.frontTire.radius;

    // Initiate right drift (steer right + brief handbrake) then power through the right turn
    for (let i = 0; i < 16; i++) {
      car.update(1 / 60, { throttle: 0.5, brake: 0, steer: 1, handbrake: 1, clutch: 0 });
    }
    let peakRightDrift = 0;
    for (let i = 0; i < 36; i++) {
      car.update(1 / 60, { throttle: 0.9, brake: 0, steer: 0.5, handbrake: 0, clutch: 0 });
      peakRightDrift = Math.max(peakRightDrift, Math.abs(car.driftAngleDeg));
    }

    // Both the nose (yaw < -0.45 rad) AND actual movement direction (vx > 4.5 m/s) carve cleanly RIGHT under real ~0.85G!
    expect(peakRightDrift).toBeGreaterThan(12);
    expect(car.yaw).toBeLessThan(-0.45);
    expect(car.vx).toBeGreaterThan(4.5);
    expect(car.x - -3.2).toBeGreaterThan(1.3);
  });

  it('stops turning and goes dead-straight at 100 km/h when arrow keys are released (telemetry regression)', () => {
    const track = loadAkinaTrack();
    const car = new DriftCarPhysics(track);

    // 100 km/h (27.8 m/s) straight along -Z (replicating t=6.77 in real driving log)
    car.vx = 0;
    car.vz = -27.8;
    car.gear = 3;
    car.rpm = 5600;
    for (const w of car.wheels) w.omega = 27.8 / AE86_SPEC.frontTire.radius;

    // Brief 0.25s right tap
    for (let i = 0; i < 15; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
    }
    // Release arrow keys for 0.65s while keeping full throttle
    for (let i = 0; i < 40; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
    }

    // Car MUST settle straight (no runaway self-turning like the old -20 deg/s bug!)
    expect(Math.abs((car.yawRate * 180) / Math.PI)).toBeLessThan(6.0);
    expect(Math.abs(car.driftAngleDeg)).toBeLessThan(3.0);
  });

  it('requires slowing down before Hairpin 1: washes wide at 105 km/h without braking, succeeds when braking to ~52 km/h', () => {
    const track = loadAkinaTrack();
    const hp1Start = track.points.find((p) => p.section === 'Hairpin 1 (Left)')!;

    // 1) Try entering Hairpin 1 way too fast (105 km/h) WITHOUT braking -> MUST wash wide into outer wall!
    const fastCar = new DriftCarPhysics(track);
    const fastStartS = hp1Start.s - 10;
    fastCar.resetAtS(fastStartS);
    const pFast = track.sampleAtS(fastStartS);
    fastCar.vx = pFast.fx * 29.2; // 105 km/h
    fastCar.vz = pFast.fz * 29.2;
    fastCar.gear = 3;
    fastCar.rpm = 6000;
    let fastHitOuter = false;
    for (let i = 0; i < 160; i++) {
      fastCar.update(1 / 60, { throttle: 0.8, brake: 0, steer: -1, handbrake: i < 15 ? 1 : 0, clutch: 0 });
      if (fastCar.trackProj.lateralOffset > 4.6) fastHitOuter = true;
    }
    expect(fastHitOuter).toBe(true); // Real Newtonian physics: cannot take a 20m hairpin at 105 km/h!

    // 2) Now brake properly from 85 km/h down to ~50 km/h before Hairpin 1, then drift smoothly through!
    const car = new DriftCarPhysics(track);
    const startS = hp1Start.s - 28;
    car.resetAtS(startS);
    const p0 = track.sampleAtS(startS);
    car.vx = p0.fx * 23.6; // 85 km/h approach
    car.vz = p0.fz * 23.6;
    car.gear = 3;
    car.rpm = 5400;
    for (const w of car.wheels) w.omega = 23.6 / AE86_SPEC.frontTire.radius;

    let maxDrift = 0;
    let hitOuterWall = false;
    for (let i = 0; i < 490; i++) {
      const proj = car.trackProj;
      const aim = track.sampleAtS(proj.s + 14);
      const apexOff = aim.isHairpin ? -2.4 : 0;
      const dx = aim.centerX + aim.rx * apexOff - car.x;
      const dz = aim.centerZ + aim.rz * apexOff - car.z;
      const aimYaw = Math.atan2(-dx, -dz);
      const velYaw = Math.atan2(-car.vx, -car.vz);
      const wrap = (a: number) => {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
      };
      const blendYaw = car.yaw + wrap(velYaw - car.yaw) * 0.55;
      const yawErr = wrap(aimYaw - blendYaw);
      let steer = Math.max(-1, Math.min(1, -yawErr * 1.6));
      if (car.driftAngleDeg > 26) {
        steer = Math.min(1, steer + (car.driftAngleDeg - 26) * 0.06);
      } else if (car.driftAngleDeg < -26) {
        steer = Math.max(-1, steer + (car.driftAngleDeg + 26) * 0.06);
      }
      const speedKmh = Math.hypot(car.vx, car.vz) * 3.6;
      let brk = 0;
      let thr = Math.abs(car.driftAngleDeg) > 30 ? 0.2 : aim.isHairpin ? (speedKmh > 48 ? 0.25 : 0.62) : 0.95;
      if (proj.s < hp1Start.s + 6 && speedKmh > 46) {
        brk = 0.95;
        thr = 0;
        steer = proj.s > hp1Start.s - 8 ? -0.8 : steer;
      }
      car.update(1 / 60, { throttle: thr, brake: brk, steer, handbrake: 0, clutch: 0 });
      maxDrift = Math.max(maxDrift, Math.abs(car.driftAngleDeg));
      if (car.guardrailImpact > 0.25 && car.trackProj.lateralOffset > 4.2) {
        hitOuterWall = true;
      }
    }

    expect(car.trackProj.s).toBeGreaterThan(hp1Start.s + 70);
    expect(maxDrift).toBeGreaterThan(15);
    expect(maxDrift).toBeLessThan(65);
    expect(hitOuterWall).toBe(false);
  });

  it('exhibits real FR throttle oversteer (throttle deepens drift; lift-off settles rear)', () => {
    const track = loadAkinaTrack();
    const runScenario = (midDriftThrottle: number) => {
      const car = new DriftCarPhysics(track);
      car.x = 3.0;
      car.vx = 0;
      car.vz = -18.5;
      car.gear = 2;
      car.rpm = 5600;
      // Kick into left drift
      for (let i = 0; i < 14; i++) {
        car.update(1 / 60, { throttle: 0.3, brake: 0, steer: -1, handbrake: 1, clutch: 0 });
      }
      // Hold neutral steering with either full throttle OR off-throttle
      let avgDrift = 0;
      for (let i = 0; i < 30; i++) {
        car.update(1 / 60, { throttle: midDriftThrottle, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
        avgDrift += Math.abs(car.driftAngleDeg);
      }
      return avgDrift / 30;
    };

    const fullThrottleDrift = runScenario(1.0);
    const liftOffDrift = runScenario(0.0);
    expect(fullThrottleDrift).toBeGreaterThan(liftOffDrift + 4.0);
  });

  it('initiates a drift via Trail Braking (brake + turn) without using handbrake', () => {
    const track = loadAkinaTrack();
    const car = new DriftCarPhysics(track);
    car.x = 3.0;
    car.vx = 0;
    car.vz = -21.0; // 75 km/h
    car.gear = 2;
    car.rpm = 6200;

    let enteredDrift = false;
    let peakDrift = 0;
    for (let i = 0; i < 32; i++) {
      car.update(1 / 60, { throttle: 0, brake: 0.85, steer: -1, handbrake: 0, clutch: 0 });
      if (car.isDrifting) enteredDrift = true;
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }

    expect(enteredDrift).toBe(true);
    expect(peakDrift).toBeGreaterThan(10);
  });
});
