import { FastBoatDriftCar } from '../physics/fastBoatPhysics';
import { TougeMapId } from '../physics/maps';
import { TougeTrack } from '../physics/track';
import { GameModeId, getModeConfig, MAP_RIVALS, RivalProfile } from './modes';

export type NpcCarStyle = 'kei-van' | 'sedan' | 'hatch' | 'box-truck' | 'hk-taxi' | 'hk-minibus' | 'hk-bus';

export interface RivalState {
  profile: RivalProfile;
  s: number;
  lat: number;
  targetLat: number;
  speed: number; // m/s
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  driftAngle: number;
  braking: boolean;
  finished: boolean;
  finishTime: number | null;
  hitCooldown: number;
  wheelSpin: number;
}

export interface NpcCarState {
  id: number;
  style: NpcCarStyle;
  color: number;
  /** +1 = downhill (left lane, same dir as player), -1 = oncoming uphill (right lane!) */
  direction: 1 | -1;
  laneIdx: number;
  s: number;
  lat: number;
  cruiseSpeed: number; // m/s
  speed: number;
  halfWidth: number;
  halfLength: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  hitCooldown: number;
  nearMissAwarded: boolean;
  wheelSpin: number;
  // Full 3D NPC crash, airborne launch & barrel-roll state (NPC 車一齊炒!)
  crashed: boolean;
  crashTimer: number;
  crashVx: number;
  crashVz: number;
  airHeight: number;
  airVy: number;
  crashYawVel: number;
  crashPitch: number;
  crashPitchVel: number;
  crashRoll: number;
  crashRollVel: number;
  massFactor: number;
}

export interface CrashSparkEvent {
  x: number;
  y: number;
  z: number;
  intensity: number;
}

export interface ActorsHudSnapshot {
  modeId: GameModeId;
  hasRival: boolean;
  hasTraffic: boolean;
  rivalName: string;
  rivalCar: string;
  rivalTeam: string;
  /** Positive = player ahead of rival (in meters); Negative = player behind rival */
  gapMeters: number;
  playerProgressPct: number;
  rivalProgressPct: number;
  battleOutcome: 'racing' | 'win' | 'lose';
  nearMissCount: number;
  nearMissCombo: number;
  nearMissLastPts: number;
  nearMissFlash: boolean;
  collisionCount: number;
  collisionFlash: boolean;
  npcCount: number;
  rivalPos: { x: number; z: number; yaw: number } | null;
  npcMarkers: Array<{ x: number; z: number; oncoming: boolean }>;
}

const NPC_COLORS = [
  0xd1d5db, // Silver metallic
  0xf3f4f6, // Pearl white
  0x334155, // Dark slate
  0x1e3a5f, // Midnight navy
  0x4b5563, // Gunmetal
  0x7f1d1d, // Deep maroon
  0x14532d, // Forest green
  0x92400e, // Bronze
];

const NPC_STYLES: NpcCarStyle[] = ['sedan', 'kei-van', 'hatch', 'sedan'];
const HIGHWAY_STYLES: NpcCarStyle[] = ['box-truck', 'sedan', 'kei-van', 'hatch', 'sedan', 'box-truck', 'sedan'];
// Stagger the first vehicles so the left lane does not hide the entire pack.
const HK_CRUISE_LANES = [0, 2, 1, 2, 1, 0, 1, 0, 2];
const HK_HIGHWAY_STYLES: NpcCarStyle[] = ['hk-bus', 'hk-taxi', 'hk-minibus', 'sedan', 'hk-taxi', 'box-truck', 'hk-taxi', 'hk-minibus', 'hatch'];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function expDecay(cur: number, target: number, rate: number, dt: number): number {
  return target + (cur - target) * Math.exp(-rate * dt);
}

/**
 * Pure simulation manager for 1v1 Initial D Rival AI, bidirectional Japanese touge NPC traffic,
 * 2D OBB car-to-car collisions, Near-Miss bonuses, and live battle gap tracking.
 * Zero DOM / WebGL dependency -> 100% deterministic & unit-testable!
 */
export class TougeActorsManager {
  public modeId: GameModeId = 'time-attack';
  public mapId: TougeMapId = 'akina';
  private track: TougeTrack;

  public rival: RivalState | null = null;
  public npcs: NpcCarState[] = [];
  /** Optional user override for exact NPC traffic count (0..80); null = mode default. */
  public customNpcCount: number | null = null;
  /** Per-frame spark bursts emitted by crashing/bouncing NPC vehicles (consumed by DriftVFX!) */
  public npcSparkEvents: CrashSparkEvent[] = [];

  private rivalSpeedProfile: Float32Array = new Float32Array(0);

  public nearMissCount = 0;
  public nearMissCombo = 0;
  public nearMissComboTimer = 0;
  public nearMissLastPts = 0;
  public nearMissFlashTimer = 0;
  public collisionCount = 0;
  public collisionFlashTimer = 0;
  public battleOutcome: 'racing' | 'win' | 'lose' = 'racing';

  constructor(track: TougeTrack, mapId: TougeMapId, modeId: GameModeId = 'time-attack') {
    this.track = track;
    this.mapId = mapId;
    this.modeId = modeId;
    this.rebuildSpeedProfile();
    this.reset(track.data.startS);
  }

  public configure(track: TougeTrack, mapId: TougeMapId, modeId: GameModeId, playerStartS?: number) {
    this.track = track;
    this.mapId = mapId;
    this.modeId = modeId;
    this.rebuildSpeedProfile();
    this.reset(playerStartS ?? track.data.startS);
  }

  /**
   * Precompute curvature-aware racing speed profile along the entire 3D track so the Rival AI
   * brakes authentically BEFORE hairpins & 90° elbows and rockets down straights!
   */
  private rebuildSpeedProfile() {
    const pts = this.track.points;
    const n = pts.length;
    const profile = new Float32Array(n);
    const rivalCfg = MAP_RIVALS[this.mapId];
    const latAccelCap = 12.6 * rivalCfg.paceFactor; // ~1.28G realistic fast touge cornering
    const maxStraightMs = 38.5 * rivalCfg.paceFactor; // ~138-146 km/h top touge pace

    for (let i = 0; i < n; i++) {
      const k = Math.abs(pts[i].kappa);
      const vCurve = k > 0.0018 ? Math.sqrt(latAccelCap / k) : maxStraightMs;
      profile[i] = clamp(vCurve, 13.0, maxStraightMs);
    }

    // Backward braking envelope pass (rival brakes smoothly at ~8.2 m/s² before every bend!)
    const brakeDecel = 8.2;
    for (let i = n - 2; i >= 0; i--) {
      const ds = Math.max(0.5, pts[i + 1].s - pts[i].s);
      const vNext = profile[i + 1];
      const vMaxEntry = Math.sqrt(vNext * vNext + 2 * brakeDecel * ds);
      if (profile[i] > vMaxEntry) {
        profile[i] = vMaxEntry;
      }
    }

    // Forward acceleration smoothing
    const accelMax = 5.4;
    for (let i = 1; i < n; i++) {
      const ds = Math.max(0.5, pts[i].s - pts[i - 1].s);
      const vPrev = profile[i - 1];
      const vMaxAccel = Math.sqrt(vPrev * vPrev + 2 * accelMax * ds);
      if (profile[i] > vMaxAccel) {
        profile[i] = vMaxAccel;
      }
    }

    this.rivalSpeedProfile = profile;
  }

  public setCustomNpcCount(count: number | null, playerS: number) {
    this.customNpcCount = count === null ? null : clamp(Math.round(count), 0, 80);
    this.spawnTraffic(playerS);
  }

  // The narrower Route 7 westbound carriageway still carries three lanes.
  private get isHighway() {
    return this.mapId === 'lungcheung' || this.mapId === 'wangan';
  }

  public getDefaultNpcCount(): number {
    const mode = getModeConfig(this.modeId);
    if (!mode.hasTraffic) return 0;
    const isMultiLaneHighway = this.isHighway;
    if (isMultiLaneHighway) {
      const isHk = this.mapId === 'lungcheung';
      return mode.denseTraffic ? (isHk ? 38 : 42) : (isHk ? 22 : 24);
    }
    return mode.denseTraffic ? 26 : 14;
  }

  public reset(playerS: number) {
    const mode = getModeConfig(this.modeId);
    this.nearMissCount = 0;
    this.nearMissCombo = 0;
    this.nearMissComboTimer = 0;
    this.nearMissLastPts = 0;
    this.nearMissFlashTimer = 0;
    this.collisionCount = 0;
    this.collisionFlashTimer = 0;
    this.battleOutcome = 'racing';

    const rw = this.track.data.roadHalfWidth;
    const startS = Math.max(this.track.data.startS, playerS);

    // 1. Spawn signature 1v1 Rival right ahead on the downhill grid (Initial D chase battle!)
    if (mode.hasRival) {
      const profile = MAP_RIVALS[this.mapId];
      const rS = Math.min(this.track.data.finishS - 80, startS + 13.0);
      const rLat = rw * 0.34;
      const p = this.track.sampleAtS(rS);
      const yaw = -Math.atan2(p.fx, -p.fz);
      this.rival = {
        profile,
        s: rS,
        lat: rLat,
        targetLat: rLat,
        speed: 0,
        x: p.centerX + p.rx * rLat,
        y: p.elevationY - rLat * Math.sin(p.bank),
        z: p.centerZ + p.rz * rLat,
        yaw,
        pitch: Math.atan(p.grade),
        roll: p.bank,
        driftAngle: 0,
        braking: false,
        finished: false,
        finishTime: null,
        hitCooldown: 0,
        wheelSpin: 0,
      };
    } else {
      this.rival = null;
    }

    // 2. Spawn NPC Traffic (mode default or user-chosen count 0..80!)
    this.spawnTraffic(startS, true);
  }

  private spawnTraffic(playerS: number, atStart = false) {
    const mode = getModeConfig(this.modeId);
    const rw = this.track.data.roadHalfWidth;
    const startS = Math.max(this.track.data.startS, playerS);
    const desiredCount = this.customNpcCount !== null ? this.customNpcCount : this.getDefaultNpcCount();

    this.npcs = [];
    if (desiredCount <= 0) return;

    const finishS = this.track.data.finishS;
    const isHk = this.mapId === 'lungcheung' || this.mapId === 'hkisland';
    const isMultiLaneHighway = this.isHighway;

    if (isMultiLaneHighway) {
      const isHk = this.mapId === 'lungcheung';
      const lanes = isHk
        ? [-rw * 0.66, 0.0, rw * 0.66] // Authentic 3-lane HK Lung Cheung Road!
        : [-rw * 0.74, -rw * 0.25, rw * 0.25, rw * 0.74]; // 4-lane Wangan Expressway!
      const nLanes = lanes.length;
      const cruise = isHk && this.modeId === 'traffic-run';
      const styles = isHk ? HK_HIGHWAY_STYLES : HIGHWAY_STYLES;
      const laneBaseKmh = isHk ? [64, 86, 108] : [68, 86, 104, 122];
      const count = desiredCount;
      const maxSpan = Math.max(220, finishS - startS - 110);
      const packSpan = Math.min(maxSpan, Math.max(1100, count * (mode.denseTraffic ? 30 : 38)));
      const step = packSpan / Math.max(1, count);

      for (let i = 0; i < count; i++) {
        let laneIdx = cruise ? HK_CRUISE_LANES[i % HK_CRUISE_LANES.length] : (i * 3 + (i >> 2)) % nLanes;
        // Keep the longer sight distance for live changes at cruising speed.
        const groupStart = cruise && atStart && i < 3;
        const gap = groupStart ? 38 + i * 30 : 75 + i * step + ((i * 19) % 16);
        const s = clamp(startS + gap, startS + (groupStart ? 38 : 70), finishS - 75);
        if (this.wouldBlockAllLanes(s, laneIdx, -1, nLanes)) {
          laneIdx = (laneIdx + 1) % nLanes;
        }
        const laneLat = lanes[laneIdx];
        // Put the shorter minibus ahead of the double-decker.
        const styleIndex = cruise && i < 3 ? 2 - i : i;
        let style = styles[styleIndex % styles.length];
        if ((style === 'box-truck' || style === 'hk-bus') && laneIdx >= nLanes - 1) {
          style = isHk ? 'hk-taxi' : 'sedan';
        }
        const color =
          style === 'hk-taxi'
            ? 0xdc2626
            : style === 'hk-minibus'
              ? 0xfef3c7
              : style === 'hk-bus'
                ? 0xd9b978
                : style === 'box-truck'
                  ? 0xe5e7eb
                  : NPC_COLORS[(i * 5 + 1) % NPC_COLORS.length];
        const cruiseKmh = laneBaseKmh[laneIdx] + ((i % 3) - 1) * 6;
        const halfWidth =
          style === 'hk-bus' ? 1.08 : style === 'box-truck' ? 1.02 : style === 'kei-van' ? 0.78 : 0.86;
        const halfLength =
          style === 'hk-bus'
            ? 4.55
            : style === 'box-truck'
              ? 3.15
              : style === 'hk-minibus'
                ? 2.75
                : style === 'kei-van'
                  ? 1.85
                  : style === 'hatch'
                    ? 1.98
                    : 2.18;

        const p = this.track.sampleAtS(s);
        const yaw = -Math.atan2(p.fx, -p.fz);
        const massFactor =
          style === 'hk-bus' ? 0.24 : style === 'box-truck' ? 0.48 : style === 'hk-minibus' ? 0.68 : 1.0;
        this.npcs.push({
          id: i + 1,
          style,
          color,
          direction: 1,
          laneIdx,
          s,
          lat: laneLat,
          cruiseSpeed: cruiseKmh / 3.6,
          speed: cruiseKmh / 3.6,
          halfWidth,
          halfLength,
          x: p.centerX + p.rx * laneLat,
          y: p.elevationY - laneLat * Math.sin(p.bank),
          z: p.centerZ + p.rz * laneLat,
          yaw,
          pitch: Math.atan(p.grade),
          roll: p.bank,
          hitCooldown: 0,
          nearMissAwarded: false,
          wheelSpin: 0,
          crashed: false,
          crashTimer: 0,
          crashVx: 0,
          crashVz: 0,
          airHeight: 0,
          airVy: 0,
          crashYawVel: 0,
          crashPitch: 0,
          crashPitchVel: 0,
          crashRoll: 0,
          crashRollVel: 0,
          massFactor,
        });
      }
    } else {
      const fullSpan = Math.max(400, finishS - startS - 160);
      const count = desiredCount;
      // Pack dense HK city / high-NPC counts into an active rolling window around the player
      // so 26..80 cars feel genuinely bustling right in front of you instead of spread thin across 5km!
      const packSpan = isHk || count >= 20 ? Math.min(fullSpan, Math.max(680, count * 22)) : fullSpan;
      const step = packSpan / Math.max(1, count);

      for (let i = 0; i < count; i++) {
        const dir: 1 | -1 = i % 2 === 0 ? -1 : 1;
        const s = clamp(startS + 60 + i * step + (i % 3) * 8, startS + 55, finishS - 75);
        const laneIdx = dir === 1 ? 0 : 1;
        const laneLat = dir === 1 ? -rw * 0.50 : rw * 0.50;
        let style = isHk
          ? HK_HIGHWAY_STYLES[i % HK_HIGHWAY_STYLES.length]
          : NPC_STYLES[i % NPC_STYLES.length];
        // On tight HK Island backstreets, keep iconic Red Taxis, Minibuses, Sedans & occasional Buses!
        if (isHk && style === 'box-truck') style = 'hk-taxi';
        const color =
          style === 'hk-taxi'
            ? 0xdc2626
            : style === 'hk-minibus'
              ? 0xfef3c7
              : style === 'hk-bus'
                ? 0xd9b978
                : NPC_COLORS[(i * 3 + this.mapId.length) % NPC_COLORS.length];
        const cruiseKmh = dir === 1 ? 38 + (i % 4) * 5 : 42 + (i % 4) * 5;
        const halfWidth = style === 'hk-bus' ? 1.04 : style === 'kei-van' ? 0.78 : 0.85;
        const halfLength =
          style === 'hk-bus' ? 4.35 : style === 'hk-minibus' ? 2.72 : style === 'kei-van' ? 1.85 : style === 'hatch' ? 1.98 : 2.18;

        const p = this.track.sampleAtS(s);
        const baseYaw = -Math.atan2(p.fx, -p.fz);
        const yaw = dir === 1 ? baseYaw : baseYaw + Math.PI;
        this.npcs.push({
          id: i + 1,
          style,
          color,
          direction: dir,
          laneIdx,
          s,
          lat: laneLat,
          cruiseSpeed: cruiseKmh / 3.6,
          speed: cruiseKmh / 3.6,
          halfWidth,
          halfLength,
          x: p.centerX + p.rx * laneLat,
          y: p.elevationY - laneLat * Math.sin(p.bank),
          z: p.centerZ + p.rz * laneLat,
          yaw,
          pitch: dir === 1 ? Math.atan(p.grade) : -Math.atan(p.grade),
          roll: dir === 1 ? p.bank : -p.bank,
          hitCooldown: 0,
          nearMissAwarded: false,
          wheelSpin: 0,
          crashed: false,
          crashTimer: 0,
          crashVx: 0,
          crashVz: 0,
          airHeight: 0,
          airVy: 0,
          crashYawVel: 0,
          crashPitch: 0,
          crashPitchVel: 0,
          crashRoll: 0,
          crashRollVel: 0,
          massFactor: 1.0,
        });
      }
    }
  }

  public update(dt: number, player: FastBoatDriftCar, raceActive: boolean) {
    const clampedDt = clamp(dt, 0.001, 0.05);
    this.npcSparkEvents.length = 0;
    this.nearMissFlashTimer = Math.max(0, this.nearMissFlashTimer - clampedDt);
    this.collisionFlashTimer = Math.max(0, this.collisionFlashTimer - clampedDt);
    if (this.nearMissComboTimer > 0) {
      this.nearMissComboTimer = Math.max(0, this.nearMissComboTimer - clampedDt);
      if (this.nearMissComboTimer === 0) this.nearMissCombo = 0;
    }

    if (!raceActive) return;

    const playerS = player.trackProj.s;
    const finishS = this.track.data.finishS;

    // 1. Update Bidirectional NPC Traffic
    this.updateNpcs(clampedDt, playerS);

    // 2. Update 1v1 Rival AI
    if (this.rival) {
      this.updateRival(clampedDt, player, playerS, finishS);
    }

    // 3. Resolve Car-to-Car Collisions & Near-Miss Bonuses
    this.resolveInteractions(clampedDt, player);

    // 4. Evaluate 1v1 Battle Win / Lose outcome
    if (this.rival && this.battleOutcome === 'racing') {
      if (player.runFinished) {
        this.battleOutcome = this.rival.finished && this.rival.finishTime !== null && this.rival.finishTime < player.lapTime
          ? 'lose'
          : 'win';
      } else if (this.rival.finished) {
        this.battleOutcome = 'lose';
      }
    }
  }

  private updateRival(dt: number, player: FastBoatDriftCar, playerS: number, finishS: number) {
    const r = this.rival!;
    r.hitCooldown = Math.max(0, r.hitCooldown - dt);

    const pNow = this.track.sampleAtS(r.s);
    const idx = clamp(pNow.index, 0, this.rivalSpeedProfile.length - 1);
    let targetSpeed = this.rivalSpeedProfile[idx];

    if (r.finished) {
      // Coast gently after crossing finish line
      targetSpeed = Math.max(8, r.speed * 0.92);
    } else {
      // Fair Initial D competitive pacing (turns off in final 260m for an honest finish!)
      const distToFinish = finishS - r.s;
      if (distToFinish > 260) {
        const gapM = playerS - r.s; // >0 means player is ahead
        if (gapM > 14) {
          // Player pulled ahead -> rival pushes harder (+13% max)
          const boost = clamp((gapM - 14) / 70, 0, 1) * 0.13;
          targetSpeed *= 1.0 + boost;
        } else if (gapM < -32) {
          // Rival way ahead -> eases slightly (-11% max) to keep battle close & exciting!
          const ease = clamp((-gapM - 32) / 90, 0, 1) * 0.11;
          targetSpeed *= 1.0 - ease;
        }
      }
    }

    // Realistic acceleration & braking (brake lights flare whenever actively slowing for an upcoming corner!)
    const accel = 6.2 * r.profile.paceFactor;
    const decel = 10.5;
    const prevSpeed = r.speed;
    if (targetSpeed > r.speed) {
      r.speed = Math.min(targetSpeed, r.speed + accel * dt);
      r.braking = false;
    } else {
      r.speed = Math.max(targetSpeed, r.speed - decel * dt);
      const actualDecel = (prevSpeed - r.speed) / Math.max(1e-4, dt);
      r.braking = actualDecel > 2.2 || prevSpeed - targetSpeed > 0.6;
    }

    r.s = Math.min(this.track.data.totalLength - 18, r.s + r.speed * dt);
    if (!r.finished && r.s >= finishS) {
      r.finished = true;
      r.finishTime = player.lapTime;
    }

    // Racing line + smart NPC traffic dodging!
    const rw = this.track.data.roadHalfWidth;
    const pAhead = this.track.sampleAtS(r.s + 24);
    let desiredLat = 0;
    if (Math.abs(pAhead.kappa) > 0.012) {
      // Hug inside apex through curves!
      desiredLat = (pAhead.kappa > 0 ? 1 : -1) * rw * 0.44;
    } else {
      desiredLat = rw * 0.28;
    }

    // Dodge any NPC vehicle 10..70m ahead of rival
    for (const npc of this.npcs) {
      const ds = npc.s - r.s;
      if (ds > -4 && ds < 68) {
        if (Math.abs(desiredLat - npc.lat) < 2.4) {
          desiredLat = npc.lat > 0 ? -rw * 0.48 : rw * 0.48;
        }
      }
    }
    desiredLat = clamp(desiredLat, -(rw - 1.15), rw - 1.15);
    r.targetLat = desiredLat;
    r.lat = expDecay(r.lat, r.targetLat, 2.8, dt);

    // Update 3D world pose + authentic visual drift angle & outward centrifugal roll!
    const p = this.track.sampleAtS(r.s);
    const latAccel = p.kappa * r.speed * r.speed; // + turning right
    const targetDrift =
      Math.abs(latAccel) > 6.5 ? clamp(Math.sign(latAccel) * ((Math.abs(latAccel) - 6.5) / 8.0) * 0.34, -0.36, 0.36) : 0;
    r.driftAngle = expDecay(r.driftAngle, targetDrift, 5.5, dt);

    const roadYaw = -Math.atan2(p.fx, -p.fz);
    // Turning right (latAccel > 0) pitches nose MORE right (decreases yaw in Three.js)
    r.yaw = roadYaw - r.driftAngle;
    r.x = p.centerX + p.rx * r.lat;
    r.z = p.centerZ + p.rz * r.lat;
    r.y = p.elevationY - r.lat * Math.sin(p.bank);
    r.pitch = Math.atan(p.grade) + (r.braking ? -0.025 : 0.012);
    // Outward centrifugal body roll (+Z roll leans roof LEFT when turning RIGHT!)
    const latG = clamp(latAccel / 9.81, -1.6, 1.6);
    r.roll = p.bank + latG * 0.068;
    r.wheelSpin += (r.speed / 0.30) * dt;
  }

  private updateNpcs(dt: number, playerS: number) {
    const finishS = this.track.data.finishS;
    const startS = this.track.data.startS;
    const isMultiLane = this.isHighway;
    const nLanes = this.mapId === 'lungcheung' ? 3 : 4;

    for (const npc of this.npcs) {
      npc.hitCooldown = Math.max(0, npc.hitCooldown - dt);

      // FULL 3D CRASHED NPC PHYSICS: flies airborne, barrel-rolls, bounces off guardrails & triggers pileups!
      if (npc.crashed) {
        this.stepCrashedNpc(npc, dt, playerS, isMultiLane, nLanes, startS, finishS);
        continue;
      }

      const pCur = this.track.sampleAtS(npc.s);
      // NPCs slow down naturally in tight hairpins & corners, AND avoid rear-ending slower cars in the same lane!
      const cornerSlow = Math.abs(pCur.kappa) > 0.025 ? 0.68 : 1.0;
      let targetSpd = npc.cruiseSpeed * cornerSlow;

      if (isMultiLane) {
        for (const other of this.npcs) {
          if (other.id === npc.id || other.laneIdx !== npc.laneIdx) continue;
          const ds = other.s - npc.s;
          const minFollow = npc.halfLength + other.halfLength + 16;
          if (ds > 0 && ds < minFollow) {
            targetSpd = Math.min(targetSpd, other.speed * (ds < minFollow * 0.55 ? 0.84 : 0.98));
          }
        }
      }

      npc.speed = expDecay(npc.speed, targetSpd, 3.0, dt);
      npc.s += npc.direction * npc.speed * dt;

      if (isMultiLane) {
        // Dense rolling expressway pack: recycle passed cars seamlessly 230..540m ahead with guaranteed weaving gap!
        if (npc.s < playerS - 68 || npc.s > finishS - 35) {
          const respawnS = playerS + 230 + ((npc.id * 59) % 310);
          if (
            respawnS < finishS - 70 &&
            !this.isLaneCrowded(respawnS, npc.laneIdx, npc.id, 30) &&
            !this.wouldBlockAllLanes(respawnS, npc.laneIdx, npc.id, nLanes)
          ) {
            npc.s = respawnS;
            npc.speed = npc.cruiseSpeed;
            npc.nearMissAwarded = false;
          }
        }
      } else {
        // Recycle oncoming uphill cars seamlessly ahead of player once passed!
        if (npc.direction === -1 && npc.s < Math.max(startS + 10, playerS - 55)) {
          const respawnS = playerS + 260 + ((npc.id * 73) % 240);
          if (respawnS < finishS - 90 && !this.isNpcCrowded(respawnS, npc.direction, npc.id)) {
            npc.s = respawnS;
            npc.nearMissAwarded = false;
          } else {
            npc.s = finishS - 65;
            npc.nearMissAwarded = false;
          }
        }
        if (npc.direction === 1 && (npc.s < playerS - 75 || npc.s > finishS - 40)) {
          const respawnS = playerS + 180 + ((npc.id * 53) % 340);
          if (respawnS < finishS - 70 && !this.isNpcCrowded(respawnS, 1, npc.id)) {
            npc.s = respawnS;
            npc.nearMissAwarded = false;
          } else if (npc.s > finishS - 40) {
            npc.s = Math.max(startS + 60, playerS - 110);
            npc.nearMissAwarded = false;
          }
        }
      }

      const p = this.track.sampleAtS(npc.s);
      const baseYaw = -Math.atan2(p.fx, -p.fz);
      npc.yaw = npc.direction === 1 ? baseYaw : baseYaw + Math.PI;
      npc.x = p.centerX + p.rx * npc.lat;
      npc.z = p.centerZ + p.rz * npc.lat;
      npc.y = p.elevationY - npc.lat * Math.sin(p.bank);
      npc.pitch = npc.direction === 1 ? Math.atan(p.grade) : -Math.atan(p.grade);
      npc.roll = npc.direction === 1 ? p.bank : -p.bank;
      npc.wheelSpin += (npc.speed / 0.28) * dt;
    }
  }

  private clearNpcCrash(npc: NpcCarState) {
    npc.crashed = false;
    npc.crashTimer = 0;
    npc.crashVx = 0;
    npc.crashVz = 0;
    npc.airHeight = 0;
    npc.airVy = 0;
    npc.crashYawVel = 0;
    npc.crashPitch = 0;
    npc.crashPitchVel = 0;
    npc.crashRoll = 0;
    npc.crashRollVel = 0;
    npc.speed = npc.cruiseSpeed;
  }

  private launchNpcCrash(
    npc: NpcCarState,
    hitDirX: number,
    hitDirZ: number,
    relImpactKmh: number,
    baseVx: number,
    baseVz: number
  ) {
    const effKmh = relImpactKmh * (0.45 + 0.55 * npc.massFactor);
    const impulseMs = clamp((relImpactKmh / 3.6) * (0.65 * npc.massFactor + 0.22), 5.0, 48.0);
    npc.crashed = true;
    npc.crashTimer = 0;
    npc.crashVx = baseVx + hitDirX * impulseMs;
    npc.crashVz = baseVz + hitDirZ * impulseMs;

    // Speed-proportional vertical launch & 3D barrel-roll for the struck NPC!
    if (effKmh >= 48) {
      const u = clamp((effKmh - 42) / 135, 0.08, 1.3);
      const u2 = u * u;
      npc.airVy = Math.max(npc.airVy, clamp(2.6 + u2 * 19.0 * (0.45 + 0.55 * npc.massFactor), 2.5, 21.0));
      const spinSign = (npc.id % 2 === 0 ? 1 : -1);
      npc.crashRollVel += spinSign * (2.2 + u * 11.5) * npc.massFactor;
      npc.crashPitchVel += (1.8 + u * 9.5) * npc.massFactor;
      npc.crashYawVel += spinSign * (2.4 + u * 8.5) * (0.5 + 0.5 * npc.massFactor);
    } else {
      // Lower-speed shunt (~30-45 km/h): spins sideways & skids hard without unrealistic flying!
      const spinSign = (npc.id % 2 === 0 ? 1 : -1);
      npc.crashYawVel += spinSign * clamp(effKmh * 0.075, 1.2, 3.8);
      npc.crashRollVel += spinSign * clamp(effKmh * 0.03 * npc.massFactor, 0.3, 1.4);
    }

    this.npcSparkEvents.push({
      x: npc.x,
      y: npc.y + 0.65,
      z: npc.z,
      intensity: clamp(relImpactKmh / 100, 0.35, 1.0),
    });
  }

  private stepCrashedNpc(
    npc: NpcCarState,
    dt: number,
    playerS: number,
    isMultiLane: boolean,
    nLanes: number,
    startS: number,
    finishS: number
  ) {
    npc.crashTimer += dt;
    // Integrate ballistic motion + ground friction
    const grounded = npc.airHeight <= 0.04;
    const drag = grounded ? Math.exp(-1.85 * dt) : Math.exp(-0.22 * dt);
    npc.crashVx *= drag;
    npc.crashVz *= drag;
    npc.x += npc.crashVx * dt;
    npc.z += npc.crashVz * dt;

    // Project onto track & bounce off guardrails with sparks!
    const proj = this.track.project(npc.x, npc.z);
    npc.s = proj.s;
    const maxLat = Math.max(1.2, this.track.data.guardrailOffset - npc.halfWidth - 0.15);
    if (Math.abs(proj.lateralOffset) > maxLat) {
      const side = Math.sign(proj.lateralOffset);
      const excess = Math.abs(proj.lateralOffset) - maxLat;
      npc.x -= proj.rx * side * excess;
      npc.z -= proj.rz * side * excess;
      const vn = npc.crashVx * proj.rx + npc.crashVz * proj.rz;
      if (vn * side > 0) {
        npc.crashVx -= proj.rx * vn * 1.45;
        npc.crashVz -= proj.rz * vn * 1.45;
        if (Math.abs(vn) > 4.0) {
          npc.airVy = Math.max(npc.airVy, Math.min(8.5, Math.abs(vn) * 0.38 * npc.massFactor));
          npc.crashRollVel += side * 3.5 * npc.massFactor;
          this.npcSparkEvents.push({ x: npc.x, y: npc.y + 0.5, z: npc.z, intensity: 0.7 });
        }
      }
    }

    // Vertical gravity & bouncy tarmac slams!
    if (npc.airHeight > 0 || npc.airVy > 0.05) {
      npc.airVy -= 21.5 * dt;
      npc.airHeight += npc.airVy * dt;
      if (npc.airHeight <= 0) {
        npc.airHeight = 0;
        const landSpd = Math.abs(npc.airVy);
        if (landSpd > 3.0) {
          npc.airVy = landSpd * 0.34;
          npc.crashVx *= 0.80;
          npc.crashVz *= 0.80;
          npc.crashPitchVel *= 0.55;
          npc.crashRollVel *= 0.55;
          this.npcSparkEvents.push({
            x: npc.x,
            y: proj.elevationY + 0.3,
            z: npc.z,
            intensity: clamp(landSpd / 11, 0.3, 0.95),
          });
        } else {
          npc.airVy = 0;
        }
      }
    }

    // Integrate 3D spin & tumble angles
    const rotDamp = grounded ? Math.exp(-3.4 * dt) : Math.exp(-0.55 * dt);
    npc.crashYawVel *= rotDamp;
    npc.crashPitchVel *= rotDamp;
    npc.crashRollVel *= rotDamp;
    npc.yaw += npc.crashYawVel * dt;
    npc.crashPitch += npc.crashPitchVel * dt;
    npc.crashRoll += npc.crashRollVel * dt;

    const flipLift = (1 - Math.cos(npc.crashRoll)) * 0.45 + (1 - Math.cos(npc.crashPitch)) * 0.50;
    npc.y = proj.elevationY + npc.airHeight + flipLift;
    npc.pitch = Math.atan(proj.grade) + npc.crashPitch;
    npc.roll = proj.bank + npc.crashRoll;

    // CHAIN-REACTION PILEUPS! A fast-flying/sliding wrecked NPC knocks OTHER NPCs spinning & flying too!
    const wreckSpd = Math.hypot(npc.crashVx, npc.crashVz);
    if (wreckSpd > 6.5 && npc.crashTimer < 3.5) {
      for (const other of this.npcs) {
        if (other.id === npc.id || other.crashed || other.hitCooldown > 0) continue;
        const dx = other.x - npc.x;
        const dz = other.z - npc.z;
        const minR = npc.halfWidth + other.halfWidth + 0.9;
        if (dx * dx + dz * dz < minR * minR) {
          const dist = Math.hypot(dx, dz) || 1;
          const nx = dx / dist;
          const nz = dz / dist;
          other.hitCooldown = 0.6;
          this.launchNpcCrash(other, nx, nz, wreckSpd * 3.6 * 0.85, npc.crashVx * 0.35, npc.crashVz * 0.35);
          npc.crashVx *= 0.55;
          npc.crashVz *= 0.55;
        }
      }
    }

    // Recycle wrecked NPC cleanly far ahead after 5.5s or once player has passed > 75m!
    const behindPlayer = npc.s < playerS - 75;
    if (behindPlayer || npc.crashTimer > 6.5) {
      this.clearNpcCrash(npc);
      const respawnS = isMultiLane
        ? playerS + 250 + ((npc.id * 59) % 320)
        : Math.max(startS + 100, playerS + 260 + ((npc.id * 73) % 240));
      if (respawnS < finishS - 75 && (!isMultiLane || !this.wouldBlockAllLanes(respawnS, npc.laneIdx, npc.id, nLanes))) {
        npc.s = respawnS;
      } else {
        npc.s = Math.max(startS + 90, Math.min(finishS - 70, playerS + 320));
      }
      const p = this.track.sampleAtS(npc.s);
      const baseYaw = -Math.atan2(p.fx, -p.fz);
      npc.yaw = npc.direction === 1 ? baseYaw : baseYaw + Math.PI;
      npc.x = p.centerX + p.rx * npc.lat;
      npc.z = p.centerZ + p.rz * npc.lat;
      npc.y = p.elevationY - npc.lat * Math.sin(p.bank);
      npc.nearMissAwarded = false;
    }
  }

  private isLaneCrowded(candidateS: number, laneIdx: number, selfId: number, minGap: number): boolean {
    for (const other of this.npcs) {
      if (other.id === selfId || other.laneIdx !== laneIdx) continue;
      if (Math.abs(other.s - candidateS) < minGap) return true;
    }
    return false;
  }

  /** Guarantee at least 1 highway lane stays open in any 24m slice (never an unfair brick wall!). */
  private wouldBlockAllLanes(candidateS: number, candidateLane: number, selfId: number, nLanes = 4): boolean {
    const occupied = new Set<number>([candidateLane]);
    for (const other of this.npcs) {
      if (other.id === selfId) continue;
      if (Math.abs(other.s - candidateS) < 24) {
        occupied.add(other.laneIdx);
      }
    }
    return occupied.size >= nLanes;
  }

  private isNpcCrowded(candidateS: number, dir: 1 | -1, selfId: number): boolean {
    for (const other of this.npcs) {
      if (other.id === selfId || other.direction !== dir) continue;
      if (Math.abs(other.s - candidateS) < 48) return true;
    }
    return false;
  }

  private resolveInteractions(_dt: number, player: FastBoatDriftCar) {
    const playerSpeed = Math.hypot(player.vx, player.vz);
    const playerSpeedKmh = playerSpeed * 3.6;

    // 1. Player vs Rival collision (realistic side-to-side rubbing & rear bumping!)
    if (this.rival) {
      const r = this.rival;
      const pRival = this.track.sampleAtS(r.s);
      const rvx = pRival.fx * r.speed;
      const rvz = pRival.fz * r.speed;
      const hitRes = this.checkAndResolvePair(player, r.x, r.z, r.yaw, 0.86, 2.12, rvx, rvz, r.hitCooldown <= 0);
      if (hitRes.hit) {
        r.hitCooldown = 0.45;
        // Slight rival speed disturbance on contact
        r.speed = Math.max(6, r.speed * 0.90);
        this.collisionCount++;
        this.collisionFlashTimer = 0.85;
      }
    }

    // 2. Player vs NPC traffic collisions + Near-Miss bonus!
    for (const npc of this.npcs) {
      const dx = player.x - npc.x;
      const dz = player.z - npc.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 64) continue; // Fast 8m broadphase skip

      const pNpc = this.track.sampleAtS(npc.s);
      const nvx = npc.crashed ? npc.crashVx : pNpc.fx * npc.direction * npc.speed;
      const nvz = npc.crashed ? npc.crashVz : pNpc.fz * npc.direction * npc.speed;
      const hitRes = this.checkAndResolvePair(
        player,
        npc.x,
        npc.z,
        npc.yaw,
        npc.halfWidth,
        npc.halfLength,
        nvx,
        nvz,
        npc.hitCooldown <= 0
      );

      if (hitRes.hit) {
        npc.hitCooldown = 0.50;
        npc.nearMissAwarded = true; // No near-miss bonus if you hit them!
        this.nearMissCombo = 0;
        this.nearMissComboTimer = 0;
        this.collisionCount++;
        this.collisionFlashTimer = 0.95;

        // NPC CAR ALSO CRASHES & LAUNCHES PROPORTIONAL TO IMPACT SPEED!
        if (hitRes.relImpactKmh >= 24) {
          this.launchNpcCrash(npc, -hitRes.nx, -hitRes.nz, hitRes.relImpactKmh, nvx, nvz);
        } else {
          npc.speed = Math.max(3, npc.speed * 0.65);
        }
      } else if (!npc.crashed && !npc.nearMissAwarded && distSq < 11.6 && playerSpeedKmh > 52) {
        // Skimmed cleanly within 3.4m at > 52 km/h without hitting -> NEAR MISS COMBO BONUS!
        npc.nearMissAwarded = true;
        this.nearMissCount++;
        this.nearMissCombo = Math.min(10, this.nearMissCombo + 1);
        this.nearMissComboTimer = 4.5;
        const pts = 500 * this.nearMissCombo;
        this.nearMissLastPts = pts;
        this.nearMissFlashTimer = 1.45;
        player.addBonusPoints(pts);
      }
    }
  }

  /**
   * Local-box overlap test & realistic elastic impulse resolution between Player AE86 and an actor car.
   */
  private checkAndResolvePair(
    player: FastBoatDriftCar,
    ax: number,
    az: number,
    aYaw: number,
    aHalfW: number,
    aHalfL: number,
    avx: number,
    avz: number,
    canTrigger: boolean
  ): { hit: boolean; relImpactKmh: number; nx: number; nz: number } {
    // Transform delta into actor's local frame (localRight, localFwd)
    const aFwdX = -Math.sin(aYaw);
    const aFwdZ = -Math.cos(aYaw);
    const aRightX = Math.cos(aYaw);
    const aRightZ = -Math.sin(aYaw);

    const dx = player.x - ax;
    const dz = player.z - az;
    const localR = dx * aRightX + dz * aRightZ;
    const localF = dx * aFwdX + dz * aFwdZ;

    // Conservative player bounding circle/ellipse projected onto actor axes
    const sumW = aHalfW + 0.84;
    const sumL = aHalfL + 2.04;
    const penW = sumW - Math.abs(localR);
    const penL = sumL - Math.abs(localF);
    if (penW <= 0 || penL <= 0) return { hit: false, relImpactKmh: 0, nx: 0, nz: 0 };

    // Minimum translation vector along shallowest axis
    let nx: number;
    let nz: number;
    let pen: number;
    if (penW < penL) {
      const sgn = localR >= 0 ? 1 : -1;
      nx = aRightX * sgn;
      nz = aRightZ * sgn;
      pen = penW;
    } else {
      const sgn = localF >= 0 ? 1 : -1;
      nx = aFwdX * sgn;
      nz = aFwdZ * sgn;
      pen = penL;
    }

    const relVx = player.vx - avx;
    const relVz = player.vz - avz;
    const vn = relVx * nx + relVz * nz;
    const relSpeedMs = Math.hypot(relVx, relVz);
    const relImpactKmh = Math.max(Math.abs(vn) * 3.6, relSpeedMs * 3.6 * 0.72);

    const pushDist = pen + 0.06;
    let dvx = 0;
    let dvz = 0;
    let intensity = 0.25;
    if (vn < 0) {
      // Elastic deflection + noticeable speed scrub on hard impact
      const restitution = 0.42;
      const j = -(1 + restitution) * vn;
      dvx = nx * j - relVx * 0.22;
      dvz = nz * j - relVz * 0.22;
      intensity = clamp(relImpactKmh / 140.0, 0.18, 1.0);
    }

    player.applyExternalCollision(nx * pushDist, nz * pushDist, dvx, dvz, intensity, relImpactKmh);
    return { hit: canTrigger, relImpactKmh, nx, nz };
  }

  public getHudSnapshot(player: FastBoatDriftCar): ActorsHudSnapshot {
    const mode = getModeConfig(this.modeId);
    const startS = this.track.data.startS;
    const span = Math.max(1, this.track.data.finishS - startS);
    const playerPct = clamp(((player.trackProj.s - startS) / span) * 100, 0, 100);
    const rivalPct = this.rival ? clamp(((this.rival.s - startS) / span) * 100, 0, 100) : 0;

    return {
      modeId: this.modeId,
      hasRival: mode.hasRival && this.rival !== null,
      hasTraffic: this.npcs.length > 0,
      rivalName: this.rival ? this.rival.profile.driverZh : '',
      rivalCar: this.rival ? this.rival.profile.carName : '',
      rivalTeam: this.rival ? this.rival.profile.teamName : '',
      gapMeters: this.rival ? player.trackProj.s - this.rival.s : 0,
      playerProgressPct: playerPct,
      rivalProgressPct: rivalPct,
      battleOutcome: this.battleOutcome,
      nearMissCount: this.nearMissCount,
      nearMissCombo: this.nearMissCombo,
      nearMissLastPts: this.nearMissLastPts,
      nearMissFlash: this.nearMissFlashTimer > 0,
      collisionCount: this.collisionCount,
      collisionFlash: this.collisionFlashTimer > 0,
      npcCount: this.npcs.length,
      rivalPos: this.rival ? { x: this.rival.x, z: this.rival.z, yaw: this.rival.yaw } : null,
      npcMarkers: this.npcs.map((n) => ({
        x: n.x,
        z: n.z,
        oncoming: n.direction === -1,
      })),
    };
  }
}
