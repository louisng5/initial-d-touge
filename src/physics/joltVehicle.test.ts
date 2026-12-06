import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { TougeTrack } from './track';
import { JoltDriftCar } from './joltVehicle';
import { TrackData } from './types';

function loadAkinaTrack(): TougeTrack {
  const jsonPath = path.resolve(__dirname, '../../public/data/track_data.json');
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as TrackData;
  return new TougeTrack(raw);
}

describe('Jolt Physics WASM — AE86 Touge Vehicle Dynamics', () => {
  let track: TougeTrack;
  let car: JoltDriftCar;

  beforeAll(async () => {
    track = loadAkinaTrack();
    car = await JoltDriftCar.create(track);
  });

  afterAll(() => {
    car.dispose();
  });

  it('settles cleanly on 3D Akina mesh with all 4 wheels in contact and flush ride height', () => {
    car.resetToStart();
    for (let i = 0; i < 30; i++) {
      car.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 1, clutch: 0 });
    }

    const totalFz = car.wheels.reduce((sum, w) => sum + w.loadFz, 0);
    const groundY = car.trackProj.elevationY;
    const avgWheelY = car.wheelLocalY.reduce((a, b) => a + b, 0) / 4;

    console.log('[SETTLE]', {
      carY: +car.y.toFixed(3),
      groundY: +groundY.toFixed(3),
      deltaY: +(car.y - groundY).toFixed(3),
      wheelLocalY: car.wheelLocalY.map((v) => +v.toFixed(3)),
      loads: car.wheels.map((w) => Math.round(w.loadFz)),
      totalFz: Math.round(totalFz),
    });

    for (const w of car.wheels) {
      expect(w.loadFz).toBeGreaterThan(1500);
    }
    expect(totalFz).toBeGreaterThan(8000);
    expect(totalFz).toBeLessThan(10500);
    expect(Math.abs(car.y - groundY)).toBeLessThan(0.1);
    expect(avgWheelY).toBeGreaterThan(0.24);
    expect(avgWheelY).toBeLessThan(0.35);
  });

  it('steers RIGHT on steer=+1 and LEFT on steer=-1, and tracks dead-straight on release', () => {
    car.resetToStart();
    // Start on left side of straight at 70 km/h so we have 8m of clear tarmac to turn right without hitting guardrail
    const p = track.sampleAtS(35);
    const yaw = -Math.atan2(p.fx, -p.fz);
    car.setWorldPose(p.centerX - p.rx * 3.0, p.elevationY + 0.1, p.centerZ - p.rz * 3.0, yaw, p.fx * 19.5, p.fz * 19.5);

    const startYaw = car.yaw;
    const startLat = car.trackProj.lateralOffset;

    // Brief 0.25s right lane change
    for (let i = 0; i < 15; i++) {
      car.update(1 / 60, { throttle: 0.4, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
    }
    const rightYawDelta = car.yaw - startYaw;
    const rightLatDelta = car.trackProj.lateralOffset - startLat;
    const flSteerRight = (car.wheels[0].steerAngle * 180) / Math.PI;

    // Release steering for 0.6s -> should settle straight without spinning!
    const trace: string[] = [];
    for (let i = 0; i < 36; i++) {
      car.update(1 / 60, { throttle: 0.4, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      if (i % 9 === 8) {
        trace.push(
          `f=${i} lat=${car.trackProj.lateralOffset.toFixed(2)} yawR=${((car.yawRate * 180) / Math.PI).toFixed(1)} drift=${car.driftAngleDeg.toFixed(1)} flStr=${((car.wheels[0].steerAngle * 180) / Math.PI).toFixed(1)}`
        );
      }
    }
    const settledLatDelta = car.trackProj.lateralOffset - startLat;
    const settledYawRateDeg = Math.abs((car.yawRate * 180) / Math.PI);

    console.log('[STEER]', {
      flSteerRightDeg: +flSteerRight.toFixed(1),
      rightYawDeltaDeg: +((rightYawDelta * 180) / Math.PI).toFixed(1),
      rightLatDelta: +rightLatDelta.toFixed(2),
      settledLatDelta: +settledLatDelta.toFixed(2),
      settledYawRateDeg: +settledYawRateDeg.toFixed(1),
      trace,
    });

    expect(flSteerRight).toBeGreaterThan(2.5);
    expect(rightYawDelta).toBeLessThan(-0.04);
    expect(settledLatDelta).toBeGreaterThan(1.0);
    expect(settledYawRateDeg).toBeLessThan(6.0);
  });

  it('accelerates smoothly downhill and transfers real 3D weight forward under braking', () => {
    car.resetToStart();
    for (let i = 0; i < 270; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
    }
    const accelKmh = Math.hypot(car.vx, car.vz) * 3.6;
    const pitchAccel = (car.pitch * 180) / Math.PI;

    for (let i = 0; i < 21; i++) {
      car.update(1 / 60, { throttle: 0, brake: 1, steer: 0, handbrake: 0, clutch: 0 });
    }
    const brakeKmh = Math.hypot(car.vx, car.vz) * 3.6;
    const frontLoad = car.wheels[0].loadFz + car.wheels[1].loadFz;
    const rearLoad = car.wheels[2].loadFz + car.wheels[3].loadFz;
    const pitchBrake = (car.pitch * 180) / Math.PI;

    console.log('[ACCEL/BRAKE]', {
      accelKmh: +accelKmh.toFixed(1),
      brakeKmh: +brakeKmh.toFixed(1),
      frontLoad: Math.round(frontLoad),
      rearLoad: Math.round(rearLoad),
      pitchAccel: +pitchAccel.toFixed(2),
      pitchBrake: +pitchBrake.toFixed(2),
      gear: car.gear,
      rpm: Math.round(car.rpm),
    });

    expect(accelKmh).toBeGreaterThan(80);
    expect(brakeKmh).toBeLessThan(accelKmh - 8);
    expect(frontLoad).toBeGreaterThan(rearLoad * 1.15);
    expect(pitchBrake).toBeLessThan(pitchAccel);
  });

  it('initiates controllable FR drift with handbrake + throttle and carves into the turn', () => {
    car.resetToStart();
    const p = track.sampleAtS(40);
    const yaw = -Math.atan2(p.fx, -p.fz);
    car.setWorldPose(p.centerX + p.rx * 3.0, p.elevationY + 0.1, p.centerZ + p.rz * 3.0, yaw, p.fx * 19.5, p.fz * 19.5);

    let peakDrift = 0;
    for (let i = 0; i < 18; i++) {
      car.update(1 / 60, { throttle: 0.4, brake: 0, steer: -1, handbrake: 1, clutch: 0 });
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }
    for (let i = 0; i < 42; i++) {
      car.update(1 / 60, { throttle: 0.9, brake: 0, steer: -0.25, handbrake: 0, clutch: 0 });
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }

    console.log('[DRIFT]', {
      peakDrift: +peakDrift.toFixed(1),
      endDrift: +car.driftAngleDeg.toFixed(1),
      speedKmh: +(Math.hypot(car.vx, car.vz) * 3.6).toFixed(1),
      rearSlipDeg: +((car.wheels[2].slipAngle * 180) / Math.PI).toFixed(1),
      rlKappa: +car.wheels[2].slipRatio.toFixed(2),
      yawRateDeg: +((car.yawRate * 180) / Math.PI).toFixed(1),
    });

    expect(peakDrift).toBeGreaterThan(12);
    expect(peakDrift).toBeLessThan(65);
    expect(Number.isFinite(car.x)).toBe(true);
  });

  it('enforces real Newtonian speed limit in Hairpin 1 (washes wide at 105 km/h without braking; succeeds after braking)', () => {
    const hp1 = track.points.find((p) => p.section === 'Hairpin 1 (Left)')!;

    // 1) Too fast (105 km/h) into Hairpin 1 without braking -> MUST wash wide to outer guardrail!
    car.resetToStart();
    const pFast = track.sampleAtS(hp1.s - 10);
    const yawFast = -Math.atan2(pFast.fx, -pFast.fz);
    car.setWorldPose(pFast.centerX, pFast.elevationY + 0.1, pFast.centerZ, yawFast, pFast.fx * 29.2, pFast.fz * 29.2);

    let maxFastLat = 0;
    for (let i = 0; i < 150; i++) {
      car.update(1 / 60, { throttle: 0.7, brake: 0, steer: -1, handbrake: 0, clutch: 0 });
      maxFastLat = Math.max(maxFastLat, car.trackProj.lateralOffset);
    }

    console.log('[HP1 FAST]', {
      maxFastLat: +maxFastLat.toFixed(2),
      endSpeedKmh: +(Math.hypot(car.vx, car.vz) * 3.6).toFixed(1),
    });
    expect(maxFastLat).toBeGreaterThan(4.5);

    // 2) Brake down to ~45-50 km/h before Hairpin 1, then drift smoothly around!
    car.resetToStart();
    const pSlow = track.sampleAtS(hp1.s - 28);
    const yawSlow = -Math.atan2(pSlow.fx, -pSlow.fz);
    car.setWorldPose(pSlow.centerX, pSlow.elevationY + 0.1, pSlow.centerZ, yawSlow, pSlow.fx * 23.0, pSlow.fz * 23.0);

    let maxSlowLat = 0;
    let peakSlowDrift = 0;
    for (let i = 0; i < 420; i++) {
      const proj = car.trackProj;
      const aim = track.sampleAtS(proj.s + 13);
      const apexOff = aim.isHairpin ? -2.2 : 0;
      const dx = aim.centerX + aim.rx * apexOff - car.x;
      const dz = aim.centerZ + aim.rz * apexOff - car.z;
      const aimYaw = Math.atan2(-dx, -dz);
      const wrap = (a: number) => {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
      };
      const yawErr = wrap(aimYaw - car.yaw);
      const steer = Math.max(-1, Math.min(1, -yawErr * 1.9));
      const speedKmh = Math.hypot(car.vx, car.vz) * 3.6;
      let brk = 0;
      let thr = 0.75;
      let hb = 0;
      if (proj.s < hp1.s + 4 && speedKmh > 46) {
        brk = 0.95;
        thr = 0;
      } else if (aim.isHairpin && speedKmh > 52) {
        thr = 0.25;
      } else if (proj.s > hp1.s - 2 && proj.s < hp1.s + 8 && Math.abs(car.driftAngleDeg) < 12) {
        hb = 0.8;
        thr = 0.4;
      }
      car.update(1 / 60, { throttle: thr, brake: brk, steer, handbrake: hb, clutch: 0 });
      maxSlowLat = Math.max(maxSlowLat, car.trackProj.lateralOffset);
      peakSlowDrift = Math.max(peakSlowDrift, Math.abs(car.driftAngleDeg));
    }

    console.log('[HP1 BRAKE+DRIFT]', {
      endS: +car.trackProj.s.toFixed(1),
      targetS: +(hp1.s + 65).toFixed(1),
      maxSlowLat: +maxSlowLat.toFixed(2),
      peakSlowDrift: +peakSlowDrift.toFixed(1),
      endSpeedKmh: +(Math.hypot(car.vx, car.vz) * 3.6).toFixed(1),
    });

    expect(car.trackProj.s).toBeGreaterThan(hp1.s + 60);
    expect(maxSlowLat).toBeLessThan(5.4);
  });

  it('physically drops inside wheels into the recessed 3D Akina drainage gutter', () => {
    const hpPt = track.points.find((p) => p.isHairpin && p.gutter === -1)!;
    car.resetToStart();

    const yaw = -Math.atan2(hpPt.fx, -hpPt.fz);
    const latOffset = -(track.data.roadHalfWidth + 0.22) + 0.68;
    const gx = hpPt.x + hpPt.rx * latOffset;
    const gz = hpPt.z + hpPt.rz * latOffset;
    car.setWorldPose(gx, hpPt.y + 0.1, gz, yaw, hpPt.fx * 14, hpPt.fz * 14);

    for (let i = 0; i < 15; i++) {
      car.update(1 / 60, { throttle: 0.5, brake: 0, steer: -0.6, handbrake: 0, clutch: 0 });
    }

    console.log('[GUTTER]', {
      inGutter: car.wheels.map((w) => w.inGutter),
      wheelLocalY: car.wheelLocalY.map((v) => +v.toFixed(3)),
      rollDeg: +((car.roll * 180) / Math.PI).toFixed(2),
      isGutterHooked: car.isGutterHooked,
    });

    const leftIn = car.wheels[0].inGutter || car.wheels[2].inGutter;
    expect(leftIn).toBe(true);
    expect(car.isGutterHooked).toBe(true);
    // Real 3D rigid body physically dips & rolls left (< -4 deg) into the 14cm recessed drainage gutter!
    expect((car.roll * 180) / Math.PI).toBeLessThan(-4.0);
  });

  it('exhibits real FR throttle drift sustain (full throttle holds & widens drift after initiation vs coasting)', () => {
    const runSlide = (midThrottle: number) => {
      car.resetToStart();
      car.assistMode = 'sim'; // Pure Jolt Raw Sim without SAT counter-steer
      const p = track.sampleAtS(40);
      const yaw = -Math.atan2(p.fx, -p.fz);
      car.setWorldPose(p.centerX + p.rx * 3.0, p.elevationY + 0.1, p.centerZ + p.rz * 3.0, yaw, p.fx * 16.5, p.fz * 16.5);
      // Brief 0.18s handbrake initiation (realistic AE86 entry), then compare throttle sustain vs coasting!
      for (let i = 0; i < 11; i++) {
        car.update(1 / 60, { throttle: 0.3, brake: 0, steer: -1, handbrake: 1, clutch: 0 });
      }
      let peakDrift = 0;
      let endDrift = 0;
      let endKappa = 0;
      for (let i = 0; i < 42; i++) {
        car.update(1 / 60, { throttle: midThrottle, brake: 0, steer: -0.3, handbrake: 0, clutch: 0 });
        peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
        endDrift = Math.abs(car.driftAngleDeg);
        endKappa = Math.abs(car.wheels[2].slipRatio);
      }
      car.assistMode = 'sat-assist';
      return { peakDrift, endDrift, endKappa, speedKmh: Math.hypot(car.vx, car.vz) * 3.6 };
    };

    const fullThr = runSlide(1.0);
    const cruise = runSlide(0.15);
    console.log('[FR OVERSTEER]', {
      fullThrPeakDeg: +fullThr.peakDrift.toFixed(1),
      fullThrEndDeg: +fullThr.endDrift.toFixed(1),
      fullThrKappa: +fullThr.endKappa.toFixed(2),
      fullThrKmh: +fullThr.speedKmh.toFixed(1),
      cruisePeakDeg: +cruise.peakDrift.toFixed(1),
      cruiseEndDeg: +cruise.endDrift.toFixed(1),
    });
    expect(fullThr.peakDrift).toBeGreaterThan(10.0);
    expect(fullThr.endKappa).toBeGreaterThan(0.2);
    expect(fullThr.speedKmh).toBeGreaterThan(cruise.speedKmh + 3.0);
  });

  it('rolls glass-smooth across curved Akina mesh with zero triangle-seam bouncing (vibration regression)', () => {
    car.resetToStart();
    // 1) Check straight high-speed cruise (80 km/h on Start Straight -> Fast Sweeper)
    const pStr = track.sampleAtS(40);
    const yawStr = -Math.atan2(pStr.fx, -pStr.fz);
    car.setWorldPose(pStr.centerX, pStr.elevationY + 0.08, pStr.centerZ, yawStr, pStr.fx * 22.0, pStr.fz * 22.0);
    let maxStrJump = 0;
    let prevStrFz = car.wheels[0].loadFz;
    for (let i = 0; i < 60; i++) {
      car.update(1 / 60, { throttle: 0.3, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      const j = Math.abs(car.wheels[0].loadFz - prevStrFz);
      if (i > 14) maxStrJump = Math.max(maxStrJump, j);
      prevStrFz = car.wheels[0].loadFz;
    }

    // 2) Check curved Hairpin 3 section while staying inside road (latOff < 4.5)
    car.resetToStart();
    const hp3 = track.points.find((p) => p.section.startsWith('Hairpin 3'))!;
    const p = track.sampleAtS(hp3.s + 10);
    const yaw = -Math.atan2(p.fx, -p.fz);
    car.setWorldPose(p.centerX, p.elevationY + 0.08, p.centerZ, yaw, p.fx * 8.0, p.fz * 8.0);

    let maxFzJump = 0;
    let prevFz = car.wheels[0].loadFz;
    const spikes: string[] = [];
    for (let i = 0; i < 60; i++) {
      car.update(1 / 60, { throttle: 0.1, brake: 0, steer: -0.35, handbrake: 0, clutch: 0 });
      const jump = Math.abs(car.wheels[0].loadFz - prevFz);
      if (i > 4) {
        maxFzJump = Math.max(maxFzJump, jump);
        if (jump > 200) {
          const w = car.wheels;
          spikes.push(
            `i=${i} fl=${Math.round(w[0].loadFz)} fr=${Math.round(w[1].loadFz)} rl=${Math.round(w[2].loadFz)} rr=${Math.round(w[3].loadFz)} wy=[${car.wheelLocalY.map(v=>v.toFixed(3)).join(',')}] dy=${(car.y - car.trackProj.elevationY).toFixed(3)} pit=${((car.pitch * 180) / Math.PI).toFixed(1)} rol=${((car.roll * 180) / Math.PI).toFixed(1)}`
          );
        }
      }
      prevFz = car.wheels[0].loadFz;
    }

    console.log('[SMOOTHNESS]', { maxStrJump: Math.round(maxStrJump), maxFzJump: Math.round(maxFzJump), spikes: spikes.slice(0, 8) });
    expect(maxStrJump).toBeLessThan(260);
    expect(maxFzJump).toBeLessThan(260);
  });

  it('stays rock-solid at 95 km/h after a quick steering tap and release (no high-speed snap-spin regression)', () => {
    car.resetToStart();
    const p = track.sampleAtS(50);
    const yaw = -Math.atan2(p.fx, -p.fz);
    // Start slightly left on straight at 95 km/h (26.4 m/s)
    car.setWorldPose(p.centerX - p.rx * 2.5, p.elevationY + 0.08, p.centerZ - p.rz * 2.5, yaw, p.fx * 26.4, p.fz * 26.4);

    // Quick 0.18s right tap on full throttle (exact replay of t=242.46 in user telemetry!)
    for (let i = 0; i < 11; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
    }
    // Release steering for 0.8s on full throttle -> MUST stabilize straight instead of spinning to -87 deg!
    let peakDrift = 0;
    for (let i = 0; i < 48; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
    }

    console.log('[95KMH STABILITY]', {
      peakDrift: +peakDrift.toFixed(1),
      endDrift: +car.driftAngleDeg.toFixed(1),
      endYawRateDeg: +((car.yawRate * 180) / Math.PI).toFixed(1),
    });

    expect(peakDrift).toBeLessThan(15.0);
    expect(Math.abs(car.driftAngleDeg)).toBeLessThan(4.0);
  });

  it('does not keep turning or fishtailing after releasing arrow key under full throttle in 2nd gear (user log t=3.20 regression)', () => {
    car.resetToStart();
    const p = track.sampleAtS(35);
    const yaw = -Math.atan2(p.fx, -p.fz);
    // 58 km/h in 2nd gear on Start Straight
    car.setWorldPose(p.centerX, p.elevationY + 0.08, p.centerZ, yaw, p.fx * 16.1, p.fz * 16.1);

    // Tap right for 0.12s on FULL throttle
    for (let i = 0; i < 7; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 1, handbrake: 0, clutch: 0 });
    }
    const yawRateAtRelease = Math.abs((car.yawRate * 180) / Math.PI);
    const kappaAtRelease = Math.abs(car.wheels[2].slipRatio);

    // Release right key while STILL holding FULL throttle for 0.35s -> yawRate MUST decay smoothly, NOT accelerate!
    for (let i = 0; i < 21; i++) {
      car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
    }
    const yawRateAfterRelease = Math.abs((car.yawRate * 180) / Math.PI);

    console.log('[2ND GEAR FULL-THR TAP]', {
      kappaAtRelease: +kappaAtRelease.toFixed(2),
      yawRateAtRelease: +yawRateAtRelease.toFixed(1),
      yawRateAfterRelease: +yawRateAfterRelease.toFixed(1),
      endDriftDeg: +car.driftAngleDeg.toFixed(1),
    });

    expect(kappaAtRelease).toBeLessThan(0.25);
    expect(yawRateAfterRelease).toBeLessThan(8.0);
  });
});
