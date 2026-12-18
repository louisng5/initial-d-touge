import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { TougeTrack } from './track';
import { FastBoatDriftCar } from './fastBoatPhysics';
import { TrackData } from './types';

function loadAkinaTrack(): TougeTrack {
  const jsonPath = path.resolve(__dirname, '../../public/data/track_data.json');
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as TrackData;
  return new TougeTrack(raw);
}

describe('Fast-Boat Momentum Drift Physics Engine', () => {
  it('locks dead-straight immediately when releasing A/D at 90 km/h (zero fishtailing or spin-out)', () => {
    const track = loadAkinaTrack();
    const car = new FastBoatDriftCar(track);
    const p = track.sampleAtS(40);
    const yaw = -Math.atan2(p.fx, -p.fz);
    car.setWorldPose(p.centerX - p.rx * 2.5, p.elevationY, p.centerZ - p.rz * 2.5, yaw, p.fx * 25.0, p.fz * 25.0);

    // Quick 0.18s right tap on full throttle
    for (let i = 0; i < 11; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
    }
    const rightTurnYaw = car.yaw - yaw;

    // Release A/D while holding full throttle for 0.45s -> MUST stop rotating smoothly & track straight!
    for (let i = 0; i < 27; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
    }
    const settledYawRateDeg = Math.abs((car.yawRate * 180) / Math.PI);

    console.log('[BOAT STRAIGHT]', {
      rightTurnDeg: +((rightTurnYaw * 180) / Math.PI).toFixed(1),
      settledYawRateDeg: +settledYawRateDeg.toFixed(1),
      endDriftDeg: +car.driftAngleDeg.toFixed(1),
    });

    expect(rightTurnYaw).toBeLessThan(-0.03);
    expect(settledYawRateDeg).toBeLessThan(2.5);
    expect(Math.abs(car.driftAngleDeg)).toBeLessThan(3.0);
  });

  it('glides sideways like a fast speedboat when turning/handbraking and carves cleanly into the turn on throttle', () => {
    const track = loadAkinaTrack();
    const car = new FastBoatDriftCar(track);
    const p = track.sampleAtS(40);
    const yaw = -Math.atan2(p.fx, -p.fz);
    // Start on left edge at 65 km/h
    car.setWorldPose(p.centerX - p.rx * 3.0, p.elevationY, p.centerZ - p.rz * 3.0, yaw, p.fx * 18.0, p.fz * 18.0);

    let peakDrift = 0;
    // Pitch nose right + brief Space handbrake (0.28s) -> boat stern swings smoothly out!
    for (let i = 0; i < 17; i++) {
      car.update(1 / 60, { throttle: 0.4, brake: 0, steer: 1, handbrake: 1, clutch: 0 });
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }
    // Get back on full throttle ("propeller thrust along the nose") to carve right!
    for (let i = 0; i < 36; i++) {
      car.update(1 / 60, { throttle: 1.0, brake: 0, steer: 0.45, handbrake: 0, clutch: 0 });
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }

    console.log('[BOAT GLIDE]', {
      peakDriftDeg: +peakDrift.toFixed(1),
      endDriftDeg: +car.driftAngleDeg.toFixed(1),
      vx: +car.vx.toFixed(2),
      yawDeg: +((car.yaw * 180) / Math.PI).toFixed(1),
      speedKmh: +(Math.hypot(car.vx, car.vz) * 3.6).toFixed(1),
    });

    expect(peakDrift).toBeGreaterThan(15);
    expect(peakDrift).toBeLessThan(55);
    // Propeller thrust carves velocity vector strongly RIGHT (+X)
    expect(car.vx).toBeGreaterThan(4.5);
  });

  it('requires slowing down before Hairpin 1: washes wide at 105 km/h without braking, glides cleanly after braking to ~52 km/h', () => {
    const track = loadAkinaTrack();
    const hp1 = track.points.find((p) => p.section === 'Hairpin 1 (Left)')!;

    // 1) Too fast (105 km/h) into Hairpin 1 without braking -> momentum carries boat wide into outer guardrail!
    const fastBoat = new FastBoatDriftCar(track);
    const pFast = track.sampleAtS(hp1.s - 10);
    const yawFast = -Math.atan2(pFast.fx, -pFast.fz);
    fastBoat.setWorldPose(pFast.centerX, pFast.elevationY, pFast.centerZ, yawFast, pFast.fx * 29.2, pFast.fz * 29.2);

    let maxFastLat = 0;
    let fastHitGuardrail = false;
    for (let i = 0; i < 150; i++) {
      fastBoat.update(1 / 60, { throttle: 0.8, brake: 0, steer: -1, handbrake: 0, clutch: 0 });
      maxFastLat = Math.max(maxFastLat, fastBoat.trackProj.lateralOffset);
      if (fastBoat.guardrailImpact > 0.1) fastHitGuardrail = true;
    }

    // 2) Brake from 85 km/h down to ~50 km/h before Hairpin 1, pitch bow in, and glide cleanly around!
    const car = new FastBoatDriftCar(track);
    const pSlow = track.sampleAtS(hp1.s - 28);
    const yawSlow = -Math.atan2(pSlow.fx, -pSlow.fz);
    car.setWorldPose(pSlow.centerX, pSlow.elevationY, pSlow.centerZ, yawSlow, pSlow.fx * 23.5, pSlow.fz * 23.5);

    let maxSlowLat = 0;
    let peakSlowDrift = 0;
    for (let i = 0; i < 420; i++) {
      const proj = car.trackProj;
      const aim = track.sampleAtS(proj.s + 11);
      const apexOff = aim.isHairpin ? -3.0 : 0;
      const dx = aim.centerX + aim.rx * apexOff - car.x;
      const dz = aim.centerZ + aim.rz * apexOff - car.z;
      const aimYaw = Math.atan2(-dx, -dz);
      const velYaw = Math.atan2(-car.vx, -car.vz);
      const wrap = (a: number) => {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
      };
      // Lead the boat's nose slightly into the hairpin to compensate for sideways glide!
      const blendYaw = car.yaw + wrap(velYaw - car.yaw) * 0.45;
      const yawErr = wrap(aimYaw - blendYaw);
      const steer = Math.max(-1, Math.min(1, -yawErr * 2.2));
      const speedKmh = Math.hypot(car.vx, car.vz) * 3.6;
      let brk = 0;
      let thr = aim.isHairpin ? (speedKmh > 58 ? 0.35 : 0.85) : 0.92;
      let hb = 0;
      if (proj.s < hp1.s + 3 && speedKmh > 56) {
        brk = 0.95;
        thr = 0;
      } else if (proj.s > hp1.s && proj.s < hp1.s + 10 && Math.abs(car.driftAngleDeg) < 20) {
        hb = 1.0;
        thr = 0.45;
      }
      car.update(1 / 60, { throttle: thr, brake: brk, steer, handbrake: hb, clutch: 0 });
      maxSlowLat = Math.max(maxSlowLat, car.trackProj.lateralOffset);
      peakSlowDrift = Math.max(peakSlowDrift, Math.abs(car.driftAngleDeg));
    }

    console.log('[BOAT HP1]', {
      maxFastLat: +maxFastLat.toFixed(2),
      slowEndS: +car.trackProj.s.toFixed(1),
      targetS: +(hp1.s + 60).toFixed(1),
      maxSlowLat: +maxSlowLat.toFixed(2),
      peakSlowDrift: +peakSlowDrift.toFixed(1),
    });

    expect(fastHitGuardrail).toBe(true);
    expect(maxFastLat).toBeGreaterThan(4.0);
    expect(car.trackProj.s).toBeGreaterThan(hp1.s + 60);
    expect(maxSlowLat).toBeLessThan(4.8);
    expect(peakSlowDrift).toBeGreaterThan(10);
  });

  it('rolls glass-smooth across Hairpin 3 with zero suspension bouncing and hooks physical Akina gutter', () => {
    const track = loadAkinaTrack();
    const car = new FastBoatDriftCar(track);
    const hpPt = track.points.find((p) => p.isHairpin && p.gutter === -1)!;
    const yaw = -Math.atan2(hpPt.fx, -hpPt.fz);
    const latOffset = -(track.data.roadHalfWidth + 0.22) + 0.68;
    car.setWorldPose(hpPt.x + hpPt.rx * latOffset, hpPt.y, hpPt.z + hpPt.rz * latOffset, yaw, hpPt.fx * 14, hpPt.fz * 14);

    let maxFzJump = 0;
    let prevFz = car.wheels[0].loadFz;
    let hookedAny = false;
    let maxGutterDrop = 0;
    for (let i = 0; i < 20; i++) {
      car.update(1 / 60, { throttle: 0.5, brake: 0, steer: -0.35, handbrake: 0, clutch: 0 });
      if (car.isGutterHooked) hookedAny = true;
      maxGutterDrop = Math.max(maxGutterDrop, car.wheelLocalY[1] - car.wheelLocalY[0]);
      if (i > 4) maxFzJump = Math.max(maxFzJump, Math.abs(car.wheels[0].loadFz - prevFz));
      prevFz = car.wheels[0].loadFz;
    }

    console.log('[BOAT GUTTER & SMOOTH]', {
      hookedAny,
      maxFzJump: Math.round(maxFzJump),
      maxGutterDrop: +maxGutterDrop.toFixed(3),
    });

    expect(hookedAny).toBe(true);
    expect(maxGutterDrop).toBeGreaterThan(0.05);
    expect(maxFzJump).toBeLessThan(200);
  });

  it('rolls outward realistically (turning RIGHT leans car LEFT; turning LEFT leans car RIGHT)', () => {
    const track = loadAkinaTrack();
    const car = new FastBoatDriftCar(track);
    const p = track.sampleAtS(40);
    const yaw = -Math.atan2(p.fx, -p.fz);
    car.setWorldPose(p.centerX, p.elevationY, p.centerZ, yaw, p.fx * 18, p.fz * 18);

    // Turn RIGHT (+1) for 0.35s -> latG > 0 -> Three.js +Z roll > 0 (roof leans LEFT!)
    for (let i = 0; i < 21; i++) {
      car.update(1 / 60, { throttle: 0.7, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
    }
    const rightTurnRoll = car.roll - car.roadRoll;

    // Reset & turn LEFT (-1) for 0.35s -> latG < 0 -> Three.js +Z roll < 0 (roof leans RIGHT!)
    car.setWorldPose(p.centerX, p.elevationY, p.centerZ, yaw, p.fx * 18, p.fz * 18);
    for (let i = 0; i < 21; i++) {
      car.update(1 / 60, { throttle: 0.7, brake: 0, steer: -1, handbrake: 0, clutch: 0 });
    }
    const leftTurnRoll = car.roll - car.roadRoll;

    console.log('[OUTWARD ROLL]', {
      rightTurnRollDeg: +((rightTurnRoll * 180) / Math.PI).toFixed(2),
      leftTurnRollDeg: +((leftTurnRoll * 180) / Math.PI).toFixed(2),
    });

    expect(rightTurnRoll).toBeGreaterThan(0.025);
    expect(leftTurnRoll).toBeLessThan(-0.025);
  });

  it('loads and drives smoothly across all 7 full-length Blender-generated touge maps with genuine non-hairpin corner challenge & variety', () => {
    const mapFiles = [
      'track_akina.json',
      'track_irohazaka.json',
      'track_myogi.json',
      'track_akagi.json',
      'track_usui.json',
      'track_happogahara.json',
      'track_tsubaki.json',
    ];
    for (const file of mapFiles) {
      const jsonPath = path.resolve(__dirname, '../../public/data', file);
      const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as TrackData;
      const track = new TougeTrack(raw);
      const car = new FastBoatDriftCar(track);

      expect(raw.totalLength).toBeGreaterThan(2500);
      expect(raw.points.length).toBeGreaterThan(1250);
      expect(raw.lamps.length).toBeGreaterThan(80);
      expect(raw.points.some((p) => p.isHairpin)).toBe(true);

      // Non-hairpin corners must NOT all be easy flat-out bends: require tight braking bends (|kappa| > 0.032 => R < 31m)
      // AND varied medium/fast corners!
      const nonHairpinCurvs = raw.points.filter((p) => !p.isHairpin && Math.abs(p.kappa) > 0.008).map((p) => Math.abs(p.kappa));
      const maxNonHpKappa = Math.max(...nonHairpinCurvs);
      expect(maxNonHpKappa).toBeGreaterThan(0.032);

      // Drive 2 seconds forward + steer -> must accelerate cleanly with finite pose
      for (let i = 0; i < 120; i++) {
        car.update(1 / 60, { throttle: 1, brake: 0, steer: i > 80 ? 0.4 : 0, handbrake: 0, clutch: 0 });
      }
      expect(Math.hypot(car.vx, car.vz) * 3.6).toBeGreaterThan(40);
      expect(Number.isFinite(car.x) && Number.isFinite(car.y) && Number.isFinite(car.z)).toBe(true);
    }
  });

  it('keeps all 4 corners of the AE86 strictly inside the guardrails even when ramming perpendicular at 80 km/h', () => {
    const track = loadAkinaTrack();
    const car = new FastBoatDriftCar(track);
    const p = track.sampleAtS(60);
    // Point car perpendicular (90 deg right) directly at the right guardrail at 80 km/h!
    const roadYaw = -Math.atan2(p.fx, -p.fz);
    const perpYaw = roadYaw - Math.PI / 2;
    car.setWorldPose(p.centerX, p.elevationY, p.centerZ, perpYaw, p.rx * 22.0, p.rz * 22.0);

    const guardrail = track.data.guardrailOffset;
    let maxCornerLat = 0;
    for (let i = 0; i < 60; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      const fwdX = -Math.sin(car.yaw);
      const fwdZ = -Math.cos(car.yaw);
      const rightX = Math.cos(car.yaw);
      const rightZ = -Math.sin(car.yaw);
      // Check all 4 outer bumper corners of AE86 (±0.82m width, ±2.10m length)
      for (const sx of [-0.82, 0.82]) {
        for (const sz of [-2.10, 2.10]) {
          const cx = car.x + rightX * sx + fwdX * sz;
          const cz = car.z + rightZ * sx + fwdZ * sz;
          const cLat = Math.abs(track.project(cx, cz, car.trackProj.index).lateralOffset);
          maxCornerLat = Math.max(maxCornerLat, cLat);
        }
      }
    }

    console.log('[GUARDRAIL OBB]', { maxCornerLat: +maxCornerLat.toFixed(2), guardrail });
    expect(maxCornerLat).toBeLessThan(guardrail);
  });

  it('balances heading turn rate vs movement direction at 95 km/h (velocity genuinely curves with nose instead of plowing straight)', () => {
    const track = loadAkinaTrack();
    const car = new FastBoatDriftCar(track);
    const p = track.sampleAtS(40);
    const yaw0 = -Math.atan2(p.fx, -p.fz);
    // Start on left side of straight at 95 km/h (26.4 m/s)
    car.setWorldPose(p.centerX - p.rx * 3.0, p.elevationY, p.centerZ - p.rz * 3.0, yaw0, p.fx * 26.4, p.fz * 26.4);
    const velYaw0 = Math.atan2(-car.vx, -car.vz);

    // Hold right turn for 0.55s at 95 km/h (no handbrake)
    let peakDrift = 0;
    for (let i = 0; i < 33; i++) {
      car.update(1 / 60, { throttle: 0.9, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }
    const headingTurnDeg = Math.abs(((car.yaw - yaw0) * 180) / Math.PI);
    const velYaw1 = Math.atan2(-car.vx, -car.vz);
    const velTurnDeg = Math.abs(((velYaw1 - velYaw0) * 180) / Math.PI);

    console.log('[95KMH BALANCE]', {
      headingTurnDeg: +headingTurnDeg.toFixed(1),
      velTurnDeg: +velTurnDeg.toFixed(1),
      peakDriftDeg: +peakDrift.toFixed(1),
      ratio: +(velTurnDeg / Math.max(1, headingTurnDeg)).toFixed(2),
    });

    // Movement direction must follow at least 55% of the nose turn at 95 km/h (no plowing straight sideways!)
    expect(velTurnDeg).toBeGreaterThan(8.5);
    expect(velTurnDeg / headingTurnDeg).toBeGreaterThan(0.55);
    expect(peakDrift).toBeLessThan(18.0);
  });

  it('uses a bounded linear speed-turn curve: controlled at crawl (15 km/h), agile in hairpins (42 km/h), and still responsive at 150 km/h', () => {
    const track = loadAkinaTrack();
    const p = track.sampleAtS(40);
    const yaw0 = -Math.atan2(p.fx, -p.fz);
    const driftRad = (20 * Math.PI) / 180;
    const measureYawRate = (speedMs: number, drifted: boolean) => {
      const car = new FastBoatDriftCar(track);
      const yawStart = drifted ? yaw0 - driftRad : yaw0;
      car.setWorldPose(p.centerX, p.elevationY, p.centerZ, yawStart, p.fx * speedMs, p.fz * speedMs);
      for (let i = 0; i < 18; i++) {
        car.update(1 / 60, { throttle: 0.7, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
      }
      return Math.abs((car.yawRate * 180) / Math.PI);
    };

    const crawlYaw = measureYawRate(4.2, false);      // ~15 km/h (must NOT spin like a top!)
    const hairpinDriftYaw = measureYawRate(11.7, true); // ~42 km/h drift (agile!)
    const fastDriftYaw = measureYawRate(31.0, true);  // ~112 km/h drift (calmer)
    const topSpeedYaw = measureYawRate(41.7, false);  // ~150 km/h grip (must STILL turn cleanly!)

    console.log('[BOUNDED LINEAR CURVE]', {
      crawl15KmhDegS: +crawlYaw.toFixed(1),
      hairpin42DriftDegS: +hairpinDriftYaw.toFixed(1),
      fast112DriftDegS: +fastDriftYaw.toFixed(1),
      top150GripDegS: +topSpeedYaw.toFixed(1),
    });

    // Extreme low speed (15 km/h) stays physically grounded (< 60 deg/s)
    expect(crawlYaw).toBeLessThan(60);
    // Hairpin drift (42 km/h) is realistic & weighty (68-100 deg/s, NEVER crazy 140+ deg/s spinning!)
    expect(hairpinDriftYaw).toBeGreaterThan(68);
    expect(hairpinDriftYaw).toBeLessThan(100);
    expect(hairpinDriftYaw / fastDriftYaw).toBeGreaterThan(2.2);
    // Very high speed (150 km/h) hits clean floor and STILL turns (>= 30 deg/s, never dead!)
    expect(topSpeedYaw).toBeGreaterThan(30);
    expect(topSpeedYaw).toBeLessThan(48);
  });

  it('scales crash violence strictly with speed: 50 km/h scrapes cleanly grounded while 200 km/h rockets sky-high & tumbles', () => {
    const track = loadAkinaTrack();
    const p = track.sampleAtS(180);
    const roadYaw = -Math.atan2(p.fx, -p.fz);

    // 1) 50 km/h (13.9 m/s) wall hit at 35 deg -> stays grounded (no cartoonish flying at low speed!)
    const carSlow = new FastBoatDriftCar(track);
    const spdSlow = 50 / 3.6;
    carSlow.setWorldPose(
      p.centerX + p.rx * 2.5,
      p.elevationY,
      p.centerZ + p.rz * 2.5,
      roadYaw - 0.6,
      (p.fx * 0.82 + p.rx * 0.57) * spdSlow,
      (p.fz * 0.82 + p.rz * 0.57) * spdSlow
    );
    let peakSlowAir = 0;
    for (let i = 0; i < 90; i++) {
      carSlow.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      peakSlowAir = Math.max(peakSlowAir, carSlow.airHeight);
    }

    // 2) 200 km/h (55.6 m/s) wall hit at 45 deg -> MASSIVE sky-high launch & multi-roll!
    const carFast = new FastBoatDriftCar(track);
    const spdFast = 200 / 3.6;
    carFast.setWorldPose(
      p.centerX + p.rx * 2.5,
      p.elevationY,
      p.centerZ + p.rz * 2.5,
      roadYaw - 0.78,
      (p.fx * 0.707 + p.rx * 0.707) * spdFast,
      (p.fz * 0.707 + p.rz * 0.707) * spdFast
    );
    let peakFastAir = 0;
    let peakFastRoll = 0;
    for (let i = 0; i < 260; i++) {
      carFast.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      peakFastAir = Math.max(peakFastAir, carFast.airHeight);
      peakFastRoll = Math.max(peakFastRoll, Math.abs(carFast.crashRoll));
    }

    console.log('[CRASH SPEED SCALING]', {
      slow50PeakAirM: +peakSlowAir.toFixed(2),
      fast200PeakAirM: +peakFastAir.toFixed(2),
      fast200PeakRollRad: +peakFastRoll.toFixed(2),
    });

    expect(peakSlowAir).toBeLessThan(0.25);
    expect(peakFastAir).toBeGreaterThan(5.0);
    expect(peakFastRoll).toBeGreaterThan(1.5);
  });
});

describe('Stage practice', () => {
  it('starts fresh, survives recovery and cannot replace a full-course time', () => {
    const track = loadAkinaTrack();
    const car = new FastBoatDriftCar(track);
    car.bestLapTime = 98;
    car.lapTime = 50;
    car.driftScore = 300;
    car.startRun(track.data.finishS - 1);
    expect(car.lapTime).toBe(0);
    expect(car.driftScore).toBe(0);
    car.resetAtS(car.trackProj.s);
    expect(car.practiceRun).toBe(true);
    for (let i = 0; i < 180 && !car.runFinished; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
    }
    expect(car.runFinished).toBe(true);
    expect(car.bestLapTime).toBe(98);
    car.resetToStart();
    expect(car.practiceRun).toBe(false);
    expect(car.runFinished).toBe(false);
  });
});
