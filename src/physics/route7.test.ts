import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TougeActorsManager } from '../game/trafficAndRival';
import { FastBoatDriftCar } from './fastBoatPhysics';
import { courseConfig, practiceStarts, WestboundRoute7 } from './route7';
import { TougeTrack } from './track';

const east = new TougeTrack(JSON.parse(readFileSync('public/data/track_lungcheung.json', 'utf8')));
const west = new WestboundRoute7(east);

describe('Lung Cheung Road westbound', () => {
  it('keeps the old course intact and reports measured playable lengths', () => {
    for (const track of [east, west]) {
      const label = courseConfig('lungcheung', track === west).lengthLabel;
      expect(label).toBe(((track.data.finishS - track.data.startS) / 1000).toFixed(2) + ' km');
    }
    expect(east.data.roadHalfWidth).toBe(7.5);
    expect(west.data.roadHalfWidth).toBe(5.7);
    expect(west.sampleAtS(west.data.startS).section).toContain('九龍灣');
    expect(west.sampleAtS(west.data.finishS).section).toContain('葵涌');
    expect(west.data.finishS).toBeLessThan(west.data.totalLength);
  });

  it('tracks the opposite deck through bends, crests and both banked edges', () => {
    let maxError = 0;
    for (let s = 65; s <= 9620; s += 7.5) {
      const e = east.sampleAtS(s);
      const w = west.sampleAtS(west.atStation(s));
      for (const lat of [-5.7, 0, 5.7]) {
        const offset = 16 - lat;
        maxError = Math.max(maxError, Math.hypot(
          w.centerX + lat * w.rx - e.centerX - offset * e.rx,
          w.centerZ + lat * w.rz - e.centerZ - offset * e.rz,
          w.elevationY - lat * Math.sin(w.bank) - e.elevationY + offset * Math.sin(e.bank),
        ));
      }
      expect(e.fx * w.fx + e.fz * w.fz).toBeCloseTo(-1, 5);
    }
    expect(maxError).toBeLessThan(0.01);
    expect(west.points.every((p, i) => Number.isFinite(p.kappa + p.grade) && (!i || p.s > west.points[i - 1].s))).toBe(true);
  });

  it('restarts inside each section, with three lanes of forward traffic and a separate practice timer', () => {
    const car = new FastBoatDriftCar(west);
    const actors = new TougeActorsManager(west, 'lungcheung', 'highway-rush');
    let s = west.data.startS;
    for (const stop of practiceStarts) {
      const next = west.atStation(stop.station);
      expect(next).toBeGreaterThan(s);
      s = next;
      car.startRun(s);
      actors.reset(s);
      expect(car.practiceRun).toBe(true);
      expect(actors.npcs).toHaveLength(38);
      expect(new Set(actors.npcs.map(n => n.laneIdx)).size).toBe(3);
      expect(actors.npcs.every(n => n.direction === 1 && n.s > s && n.s < west.data.finishS &&
        Math.abs(n.lat) + n.halfWidth < west.data.roadHalfWidth)).toBe(true);
      for (let i = 0; i < 120; i++) {
        car.update(1/60, {throttle: 1, steer: 0, brake: 0, clutch: 0, handbrake: 0});
        actors.update(1/60, car, true);
      }
      expect(car.trackProj.s).toBeGreaterThan(s + 5);
      expect(Math.abs(car.trackProj.lateralOffset)).toBeLessThan(4.8);
    }
    car.resetToStart();
    expect(car.practiceRun).toBe(false);
    expect(car.trackProj.s).toBeCloseTo(west.data.startS);
  });

  it('staggers traffic in all three lanes while leaving a passable gap at each start', () => {
    const actors = new TougeActorsManager(west, 'lungcheung', 'traffic-run');
    for (const stop of practiceStarts) {
      const s = west.atStation(stop.station);
      actors.reset(s);
      const first = actors.npcs.slice(0, 3);
      expect(new Set(first.map(n => n.laneIdx)).size).toBe(3);
      expect(first.every(n => n.s - n.halfLength > s + 30 && n.s < s + 110)).toBe(true);
      for (const car of actors.npcs) {
        const nearby = actors.npcs.filter(n => Math.abs(n.s - car.s) < 24);
        expect(new Set(nearby.map(n => n.laneIdx)).size).toBeLessThan(3);
      }
    }
    actors.configure(west, 'lungcheung', 'time-attack');
    expect(actors.npcs).toHaveLength(0);
  });

  it('can drive from Kowloon Bay through the timing gate using steering and pedals alone', () => {
    const car = new FastBoatDriftCar(west);
    car.highwaySpec = true;
    let maxOffset = 0;
    // Steer toward a point 13 m ahead and hold a steady 75 km/h.
    for (let i = 0; i < 60 * 540 && !car.runFinished; i++) {
      const target = west.sampleAtS(car.trackProj.s + 13);
      const right = (target.centerX - car.x) * Math.cos(car.yaw) - (target.centerZ - car.z) * Math.sin(car.yaw);
      const speed = Math.hypot(car.vx, car.vz);
      car.update(1/60, {
        throttle: Math.min(1, Math.max(0, (21 - speed) * 0.5)),
        brake: Math.min(1, Math.max(0, (speed - 22) * 0.3)),
        steer: Math.max(-1, Math.min(1, right * 0.34)),
        handbrake: 0, clutch: 0,
      });
      maxOffset = Math.max(maxOffset, Math.abs(car.trackProj.lateralOffset));
    }
    expect(maxOffset).toBeLessThan(1.9);
    expect(car.runFinished).toBe(true);
    expect(car.bestLapTime).toBe(car.lapTime);
  });
});
