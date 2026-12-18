import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { FastBoatDriftCar } from '../physics/fastBoatPhysics';
import { TOUGE_MAPS } from '../physics/maps';
import { TougeTrack } from '../physics/track';
import { TrackData } from '../physics/types';
import { GAME_MODES, MAP_RIVALS } from './modes';
import { TougeActorsManager } from './trafficAndRival';

function loadAkinaTrack(): TougeTrack {
  const jsonPath = path.resolve(__dirname, '../../public/data/track_akina.json');
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as TrackData;
  return new TougeTrack(raw);
}

describe('Touge Game Modes — 1v1 Rival AI & Bidirectional NPC Traffic', () => {
  it('defines 5 distinct game modes and unique rivals for all 10 maps (including Wangan, HK Lung Cheung Road & HK Island)', () => {
    expect(GAME_MODES.length).toBe(5);
    expect(TOUGE_MAPS.length).toBe(10);
    for (const m of TOUGE_MAPS) {
      const r = MAP_RIVALS[m.id];
      expect(r).toBeDefined();
      expect(r.driverZh.length).toBeGreaterThan(0);
      expect(r.carName.length).toBeGreaterThan(0);
    }

    const track = loadAkinaTrack();
    const actors = new TougeActorsManager(track, 'akina', 'time-attack');
    expect(actors.rival).toBeNull();
    expect(actors.npcs.length).toBe(0);

    actors.configure(track, 'akina', 'duel-1v1');
    expect(actors.rival?.profile.driverZh).toBe('高橋啟介');
    expect(actors.npcs.length).toBe(0);

    actors.configure(track, 'akina', 'traffic-run');
    expect(actors.rival).toBeNull();
    expect(actors.npcs.length).toBeGreaterThanOrEqual(12);

    actors.configure(track, 'usui', 'street-battle');
    expect(actors.rival?.profile.driverZh).toBe('真子 & 沙雪');
    expect(actors.npcs.length).toBeGreaterThanOrEqual(12);
  });

  it('drives 1v1 Rival realistically: accelerates down start straight and brakes cleanly into Hairpin 1', () => {
    const track = loadAkinaTrack();
    const player = new FastBoatDriftCar(track);
    const actors = new TougeActorsManager(track, 'akina', 'duel-1v1');

    // Run 6 seconds from start -> rival must pull forward smoothly
    for (let i = 0; i < 360; i++) {
      player.update(1 / 60, { throttle: 0.9, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      actors.update(1 / 60, player, true);
    }
    expect(actors.rival!.s).toBeGreaterThan(track.data.startS + 80);
    expect(actors.rival!.speed * 3.6).toBeGreaterThan(75);

    // Jump to Hairpin 1 approach -> rival must brake down for tight hairpin (< 75 km/h)
    const hp1 = track.points.find((p) => p.section === 'Hairpin 1 (Left)')!;
    player.resetAtS(hp1.s - 50);
    actors.reset(hp1.s - 50);
    actors.rival!.speed = 28.0; // ~100 km/h entering approach
    let sawBraking = false;
    let minApexKmh = 999;
    for (let i = 0; i < 240; i++) {
      actors.update(1 / 60, player, true);
      if (actors.rival!.braking) sawBraking = true;
      if (actors.rival!.s >= hp1.s && actors.rival!.s <= hp1.s + 65) {
        minApexKmh = Math.min(minApexKmh, actors.rival!.speed * 3.6);
      }
    }
    expect(sawBraking).toBe(true);
    expect(minApexKmh).toBeLessThan(72);
  });

  it('runs bidirectional Japanese left-hand NPC traffic and awards Near-Miss +500 without hitting', () => {
    const track = loadAkinaTrack();
    const player = new FastBoatDriftCar(track);
    const actors = new TougeActorsManager(track, 'akina', 'traffic-run');

    const downhill = actors.npcs.filter((n) => n.direction === 1);
    const oncoming = actors.npcs.filter((n) => n.direction === -1);
    expect(downhill.length).toBeGreaterThan(4);
    expect(oncoming.length).toBeGreaterThan(4);
    // Japanese left-hand traffic: downhill in left lane (-lat), oncoming in right lane (+lat)
    expect(downhill[0].lat).toBeLessThan(0);
    expect(oncoming[0].lat).toBeGreaterThan(0);

    // Position player right beside an oncoming NPC (2.3m lateral clearance, zero overlap!) at 75 km/h -> Near Miss!
    const targetNpc = oncoming[0];
    const pNpc = track.sampleAtS(targetNpc.s);
    const yaw = -Math.atan2(pNpc.fx, -pNpc.fz);
    const passLat = targetNpc.lat - 2.35; // clean side pass!
    player.setWorldPose(
      pNpc.centerX + pNpc.rx * passLat,
      pNpc.elevationY,
      pNpc.centerZ + pNpc.rz * passLat,
      yaw,
      pNpc.fx * 21.0,
      pNpc.fz * 21.0
    );
    const scoreBefore = player.driftScore;
    actors.update(1 / 60, player, true);

    expect(actors.nearMissCount).toBe(1);
    expect(actors.collisionCount).toBe(0);
    expect(player.driftScore).toBe(scoreBefore + 500);
  });

  it('resolves car-to-car collision cleanly while keeping player strictly inside track guardrails', () => {
    const track = loadAkinaTrack();
    const player = new FastBoatDriftCar(track);
    const actors = new TougeActorsManager(track, 'akina', 'street-battle');

    // Place player overlapping head-on/offset with first NPC at 80 km/h
    const npc = actors.npcs[0];
    const pNpc = track.sampleAtS(npc.s);
    const yaw = -Math.atan2(pNpc.fx, -pNpc.fz);
    player.setWorldPose(
      npc.x + pNpc.rx * 0.4,
      pNpc.elevationY,
      npc.z + pNpc.rz * 0.4,
      yaw,
      pNpc.fx * 22.0,
      pNpc.fz * 22.0
    );
    const waterBefore = player.waterCup.waterLevel;
    actors.update(1 / 60, player, true);

    expect(actors.collisionCount).toBe(1);
    expect(player.waterCup.waterLevel).toBeLessThan(waterBefore);
    expect(Math.abs(player.trackProj.lateralOffset)).toBeLessThan(track.data.guardrailOffset);
  });

  it('spawns 42 dense 4-lane NPCs (incl. box trucks) on 5.25 km Wangan Expressway with Near-Miss combo multiplier', () => {
    const wanganPath = path.resolve(__dirname, '../../public/data/track_wangan.json');
    const raw = JSON.parse(fs.readFileSync(wanganPath, 'utf-8')) as TrackData;
    const track = new TougeTrack(raw);
    const player = new FastBoatDriftCar(track);
    player.highwaySpec = true;
    const actors = new TougeActorsManager(track, 'wangan', 'highway-rush');

    expect(raw.totalLength).toBeGreaterThan(5000);
    expect(raw.roadHalfWidth).toBeGreaterThanOrEqual(9.0);
    expect(actors.npcs.length).toBe(42);
    expect(actors.npcs.some((n) => n.style === 'box-truck')).toBe(true);
    // All 4 lanes populated
    const usedLanes = new Set(actors.npcs.map((n) => n.laneIdx));
    expect(usedLanes.size).toBe(4);

    // Trigger 2 consecutive clean Near-Miss passes -> combo builds ×1 (+500) -> ×2 (+1000) = +1500 total!
    const score0 = player.driftScore;
    for (let k = 0; k < 2; k++) {
      const npc = actors.npcs[k];
      const pNpc = track.sampleAtS(npc.s);
      const yaw = -Math.atan2(pNpc.fx, -pNpc.fz);
      const offsetSign = npc.lat > 0 ? -1 : 1;
      const passLat = npc.lat + offsetSign * (npc.halfWidth + 1.55);
      player.setWorldPose(
        pNpc.centerX + pNpc.rx * passLat,
        pNpc.elevationY,
        pNpc.centerZ + pNpc.rz * passLat,
        yaw,
        pNpc.fx * 42.0,
        pNpc.fz * 42.0
      );
      actors.update(1 / 60, player, true);
    }

    expect(actors.nearMissCount).toBe(2);
    expect(actors.nearMissCombo).toBe(2);
    expect(player.driftScore).toBe(score0 + 1500);
  });

  it('loads the eastbound HK Lung Cheung Road course and spawns 38 HK Red Taxis, Minibuses & KMB Buses across 3 lanes', () => {
    const hkPath = path.resolve(__dirname, '../../public/data/track_lungcheung.json');
    const raw = JSON.parse(fs.readFileSync(hkPath, 'utf-8')) as TrackData;
    const track = new TougeTrack(raw);
    const player = new FastBoatDriftCar(track);
    player.highwaySpec = true;
    const actors = new TougeActorsManager(track, 'lungcheung', 'highway-rush');

    expect(raw.finishS - raw.startS).toBeCloseTo(12686.9, 0);
    const ys = raw.points.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(100); // Real Beacon Hill 155m -> Choi Hung 5m elevation drop!
    expect(actors.npcs.length).toBe(38);
    expect(actors.npcs.some((n) => n.style === 'hk-taxi')).toBe(true);
    expect(actors.npcs.some((n) => n.style === 'hk-minibus')).toBe(true);
    expect(actors.npcs.some((n) => n.style === 'hk-bus')).toBe(true);
    expect(new Set(actors.npcs.map((n) => n.laneIdx)).size).toBe(3);

    for (let i = 0; i < 120; i++) {
      player.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      actors.update(1 / 60, player, true);
    }
    expect(Number.isFinite(player.x) && Number.isFinite(player.y) && Number.isFinite(player.z)).toBe(true);

    // Custom live NPC traffic count selector (0 -> 60 -> auto default!)
    actors.setCustomNpcCount(0, player.trackProj.s);
    expect(actors.npcs.length).toBe(0);
    actors.setCustomNpcCount(60, player.trackProj.s);
    expect(actors.npcs.length).toBe(60);
    actors.setCustomNpcCount(null, player.trackProj.s);
    expect(actors.npcs.length).toBe(38);

    // High-speed collision launches BOTH player AND struck NPC car airborne in 3D tumble!
    const targetNpc = actors.npcs.find((n) => n.style === 'hk-taxi') ?? actors.npcs[0];
    const pNpc = track.sampleAtS(targetNpc.s - 3.5);
    const roadYaw = -Math.atan2(pNpc.fx, -pNpc.fz);
    // Ram the HK Red Taxi from behind at 200 km/h!
    player.setWorldPose(
      pNpc.centerX + pNpc.rx * targetNpc.lat,
      pNpc.elevationY,
      pNpc.centerZ + pNpc.rz * targetNpc.lat,
      roadYaw,
      pNpc.fx * (200 / 3.6),
      pNpc.fz * (200 / 3.6)
    );
    let peakNpcAir = 0;
    let npcWentCrashed = false;
    for (let i = 0; i < 60; i++) {
      player.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      actors.update(1 / 60, player, true);
      if (targetNpc.crashed) npcWentCrashed = true;
      peakNpcAir = Math.max(peakNpcAir, targetNpc.airHeight);
    }
    expect(npcWentCrashed).toBe(true);
    expect(peakNpcAir).toBeGreaterThan(0.8);
  });

  it('loads real 4.54 km HK Island Central -> Wan Chai small streets -> Causeway Bay map with HK Taxis, Minibuses & Buses', () => {
    const hkiPath = path.resolve(__dirname, '../../public/data/track_hkisland.json');
    const raw = JSON.parse(fs.readFileSync(hkiPath, 'utf-8')) as TrackData;
    const track = new TougeTrack(raw);
    const player = new FastBoatDriftCar(track);
    const actors = new TougeActorsManager(track, 'hkisland', 'traffic-run');

    expect(raw.totalLength).toBeGreaterThan(4400);
    expect(raw.points.length).toBeGreaterThan(2000);
    expect(actors.npcs.length).toBeGreaterThanOrEqual(12);
    expect(actors.npcs.some((n) => n.style === 'hk-taxi')).toBe(true);
    expect(actors.npcs.some((n) => n.style === 'hk-minibus' || n.style === 'hk-bus')).toBe(true);

    for (let i = 0; i < 120; i++) {
      player.update(1 / 60, { throttle: 0.85, brake: 0, steer: 0, handbrake: 0, clutch: 0 });
      actors.update(1 / 60, player, true);
    }
    expect(Number.isFinite(player.x) && Number.isFinite(player.y) && Number.isFinite(player.z)).toBe(true);
  });
});
