import { ActorsHudSnapshot } from '../game/trafficAndRival';
import { CarTelemetry } from '../physics/carPhysics';
import { TougeMapConfig } from '../physics/maps';
import { TrackData } from '../physics/types';

export class TougeHUD {
  private tachoCanvas: HTMLCanvasElement;
  private tachoCtx: CanvasRenderingContext2D;
  private cupCanvas: HTMLCanvasElement;
  private cupCtx: CanvasRenderingContext2D;
  private mapCanvas: HTMLCanvasElement;
  private mapCtx: CanvasRenderingContext2D;
  private teleCanvas: HTMLCanvasElement;
  private teleCtx: CanvasRenderingContext2D;

  private speedEl: HTMLElement;
  private gearEl: HTMLElement;
  private chimeEl: HTMLElement;
  private timeEl: HTMLElement;
  private bestTimeEl: HTMLElement;
  private sectionEl: HTMLElement;
  private progressEl: HTMLElement;
  private driftBannerEl: HTMLElement;
  private driftAngleEl: HTMLElement;
  private driftComboEl: HTMLElement;
  private driftTotalEl: HTMLElement;
  private gutterBadgeEl: HTMLElement;
  private blindBadgeEl: HTMLElement;
  private nearMissBadgeEl: HTMLElement | null;
  private collisionBadgeEl: HTMLElement | null;
  private battleBannerEl: HTMLElement | null;
  private battleRivalNameEl: HTMLElement | null;
  private battleGapEl: HTMLElement | null;
  private battleDotRivalEl: HTMLElement | null;
  private battleDotPlayerEl: HTMLElement | null;
  private finishTitleEl: HTMLElement | null;
  private waterPctEl: HTMLElement;
  private telemetryPanelEl: HTMLElement;
  private finishModalEl: HTMLElement;
  private stageTitleEl: HTMLElement;
  private radarTitleEl: HTMLElement;
  private radarHintEl: HTMLElement;
  private stageCardEl: HTMLElement;
  private finishKickerEl: HTMLElement | null;
  private finishSummaryEl: HTMLElement;
  private fpsEl: HTMLElement | null;

  public telemetryVisible = true;
  private trackData: TrackData;
  private mapBounds = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
  private mapTransform = { scale: 1, ox: 0, oy: 0 };
  private staticMapCanvas: HTMLCanvasElement;
  private frameCounter = 0;
  private finishShown = false;
  private lastFpsShown = -1;

  constructor(trackData: TrackData) {
    this.trackData = trackData;
    this.computeMapBounds();

    this.tachoCanvas = document.getElementById('tacho-canvas') as HTMLCanvasElement;
    this.tachoCtx = this.tachoCanvas.getContext('2d')!;
    this.cupCanvas = document.getElementById('cup-canvas') as HTMLCanvasElement;
    this.cupCtx = this.cupCanvas.getContext('2d')!;
    this.mapCanvas = document.getElementById('map-canvas') as HTMLCanvasElement;
    this.mapCtx = this.mapCanvas.getContext('2d')!;
    this.teleCanvas = document.getElementById('telemetry-canvas') as HTMLCanvasElement;
    this.teleCtx = this.teleCanvas.getContext('2d')!;
    this.staticMapCanvas = document.createElement('canvas');
    this.staticMapCanvas.width = this.mapCanvas.width;
    this.staticMapCanvas.height = this.mapCanvas.height;
    this.renderStaticMinimap();

    this.speedEl = document.getElementById('hud-speed')!;
    this.gearEl = document.getElementById('hud-gear')!;
    this.chimeEl = document.getElementById('hud-chime')!;
    this.timeEl = document.getElementById('hud-time')!;
    this.bestTimeEl = document.getElementById('hud-best')!;
    this.sectionEl = document.getElementById('hud-section')!;
    this.progressEl = document.getElementById('hud-progress')!;
    this.driftBannerEl = document.getElementById('drift-banner')!;
    this.driftAngleEl = document.getElementById('drift-angle')!;
    this.driftComboEl = document.getElementById('drift-combo')!;
    this.driftTotalEl = document.getElementById('hud-drift-score')!;
    this.gutterBadgeEl = document.getElementById('gutter-badge')!;
    this.blindBadgeEl = document.getElementById('blind-badge')!;
    this.nearMissBadgeEl = document.getElementById('nearmiss-badge');
    this.collisionBadgeEl = document.getElementById('collision-badge');
    this.battleBannerEl = document.getElementById('battle-banner');
    this.battleRivalNameEl = document.getElementById('battle-rival-name');
    this.battleGapEl = document.getElementById('battle-gap');
    this.battleDotRivalEl = document.getElementById('battle-dot-rival');
    this.battleDotPlayerEl = document.getElementById('battle-dot-player');
    this.finishTitleEl = document.getElementById('finish-title');
    this.waterPctEl = document.getElementById('water-pct')!;
    this.telemetryPanelEl = document.getElementById('telemetry-panel')!;
    this.toggleTelemetry();
    this.finishModalEl = document.getElementById('finish-modal')!;
    this.finishSummaryEl = document.getElementById('finish-summary')!;
    this.stageTitleEl = document.getElementById('hud-stage-title')!;
    this.radarTitleEl = document.getElementById('hud-radar-title')!;
    this.radarHintEl = document.getElementById('hud-radar-hint')!;
    this.stageCardEl = document.querySelector('.stage-card') as HTMLElement;
    this.finishKickerEl = document.getElementById('finish-kicker');
    this.fpsEl = document.getElementById('hud-fps');
  }

  public setTrack(trackData: TrackData, mapCfg: TougeMapConfig) {
    this.trackData = trackData;
    this.computeMapBounds();
    this.renderStaticMinimap();
    this.finishShown = false;
    this.stageTitleEl.innerHTML = `${mapCfg.nameZh} <span class="sub">${mapCfg.nameEn}</span>`;
    this.radarTitleEl.textContent = mapCfg.radarTitle;
    this.radarHintEl.textContent = mapCfg.radarHint;
    if (this.stageCardEl) {
      this.stageCardEl.style.borderLeftColor = mapCfg.accentColor;
    }
    if (this.finishKickerEl) {
      this.finishKickerEl.textContent = `STAGE CLEAR • ${mapCfg.shortLabel}制霸`;
    }
    this.finishModalEl.classList.add('hidden');
  }

  private computeMapBounds() {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of this.trackData.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    this.mapBounds = { minX, maxX, minZ, maxZ };
  }

  private renderStaticMinimap() {
    const w = this.mapCanvas.width;
    const h = this.mapCanvas.height;
    this.staticMapCanvas.width = w;
    this.staticMapCanvas.height = h;
    const ctx = this.staticMapCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    const pad = 16;
    const spanX = Math.max(1, this.mapBounds.maxX - this.mapBounds.minX);
    const spanZ = Math.max(1, this.mapBounds.maxZ - this.mapBounds.minZ);
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    const ox = (w - spanX * scale) * 0.5;
    const oy = (h - spanZ * scale) * 0.5;
    this.mapTransform = { scale, ox, oy };

    const toMapX = (x: number) => ox + (x - this.mapBounds.minX) * scale;
    const toMapY = (z: number) => oy + (z - this.mapBounds.minZ) * scale;

    // Pre-render track spline ONCE per map load instead of 3,671 segments every frame!
    ctx.beginPath();
    const pts = this.trackData.points;
    const step = pts.length > 1000 ? 2 : 1;
    for (let i = 0; i < pts.length; i += step) {
      const p = pts[i];
      const mx = toMapX(p.x);
      const my = toMapY(p.z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    if (pts.length > 0) {
      const last = pts[pts.length - 1];
      ctx.lineTo(toMapX(last.x), toMapY(last.z));
    }
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.58)';
    ctx.stroke();

    // Pre-render hairpin highlights
    ctx.beginPath();
    let penDown = false;
    for (let i = 0; i < pts.length; i += step) {
      const p = pts[i];
      if (p.isHairpin) {
        const mx = toMapX(p.x);
        const my = toMapY(p.z);
        if (!penDown) {
          ctx.moveTo(mx, my);
          penDown = true;
        } else {
          ctx.lineTo(mx, my);
        }
      } else {
        penDown = false;
      }
    }
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#f59e0b';
    ctx.stroke();
  }

  public toggleTelemetry() {
    this.telemetryVisible = !this.telemetryVisible;
    this.telemetryPanelEl.classList.toggle('hidden', !this.telemetryVisible);
  }

  public update(
    tel: CarTelemetry,
    carX: number,
    carZ: number,
    carYaw: number,
    headlightsOn: boolean,
    actors?: ActorsHudSnapshot,
    fps?: number,
    isNight = false,
    isCrashAirborne = false,
    practice = false
  ) {
    this.frameCounter++;

    if (this.fpsEl && fps !== undefined && fps !== this.lastFpsShown) {
      this.lastFpsShown = fps;
      this.fpsEl.textContent = String(fps);
      this.fpsEl.style.color = fps >= 50 ? '#4ade80' : fps >= 35 ? '#fbbf24' : '#f87171';
    }
    // Speed, Gear & AE86 105 km/h Chime
    this.speedEl.textContent = String(Math.round(tel.speedKmh)).padStart(3, '0');
    this.gearEl.textContent = tel.gear === -1 ? 'R' : tel.gear === 0 ? 'N' : String(tel.gear);
    this.chimeEl.classList.toggle('active', tel.overSpeedChime);

    // Timing & Stage Progress
    this.timeEl.textContent = this.formatTime(tel.lapTime);
    this.bestTimeEl.textContent = practice ? '練習' : tel.bestLapTime !== null ? this.formatTime(tel.bestLapTime) : '--:--.--';
    this.sectionEl.textContent = tel.section;
    const totalKm = (this.trackData.finishS - this.trackData.startS) / 1000;
    const curKm = Math.max(0, Math.min(totalKm, (tel.progressPct / 100) * totalKm));
    this.progressEl.textContent = `${curKm.toFixed(2)}/${totalKm.toFixed(2)} km (${tel.progressPct.toFixed(0)}%)`;
    this.driftTotalEl.textContent = tel.driftScore.toLocaleString();

    // Drift Banner
    const showDrift = tel.isDrifting || tel.currentCombo > 0;
    this.driftBannerEl.classList.toggle('visible', showDrift);
    if (showDrift) {
      this.driftAngleEl.textContent = `${Math.abs(tel.driftAngleDeg).toFixed(0)}°`;
      this.driftComboEl.textContent = `+${tel.currentCombo.toLocaleString()} ×${tel.comboMultiplier.toFixed(1)}`;
    }

    // Gutter Hook, Blind Attack (nighttime only), Near-Miss & Impact Badges
    this.gutterBadgeEl.classList.toggle('visible', tel.isGutterHooked);
    this.blindBadgeEl.classList.toggle('visible', isNight && !headlightsOn);
    if (this.nearMissBadgeEl) {
      this.nearMissBadgeEl.classList.toggle('visible', Boolean(actors?.nearMissFlash));
      if (actors?.nearMissFlash) {
        const comboStr = actors.nearMissCombo > 1 ? ` ×${actors.nearMissCombo}` : '';
        this.nearMissBadgeEl.textContent = `NEAR MISS${comboStr} • 擦身連擊 +${actors.nearMissLastPts.toLocaleString()}!`;
      }
    }
    if (this.collisionBadgeEl) {
      const showCrash = isCrashAirborne || Boolean(actors?.collisionFlash);
      this.collisionBadgeEl.classList.toggle('visible', showCrash);
      if (isCrashAirborne) {
        this.collisionBadgeEl.textContent = 'CRASH AIRBORNE! 炒車飛起!';
      } else if (actors?.collisionFlash) {
        this.collisionBadgeEl.textContent = 'IMPACT • 車身碰撞!';
      }
    }

    // 1v1 Battle Live Gap & Progress Bar
    if (this.battleBannerEl) {
      const showBattle = Boolean(actors?.hasRival);
      this.battleBannerEl.classList.toggle('hidden', !showBattle);
      if (showBattle && actors) {
        if (this.battleRivalNameEl) {
          this.battleRivalNameEl.textContent = `${actors.rivalName} • ${actors.rivalCar}`;
        }
        if (this.battleGapEl) {
          const g = Math.round(actors.gapMeters);
          this.battleGapEl.textContent = g >= 0 ? `+${g}m 領先` : `${g}m 落後`;
          this.battleGapEl.classList.toggle('ahead', g >= 0);
          this.battleGapEl.classList.toggle('behind', g < 0);
        }
        if (this.battleDotRivalEl) {
          this.battleDotRivalEl.style.left = `${actors.rivalProgressPct.toFixed(1)}%`;
        }
        if (this.battleDotPlayerEl) {
          this.battleDotPlayerEl.style.left = `${actors.playerProgressPct.toFixed(1)}%`;
        }
      }
    }

    // Water cup percentage
    this.waterPctEl.textContent = `${Math.round(tel.waterCup.waterLevel)}%`;

    // Finish Modal (render summary once upon crossing finish line!)
    if (tel.runFinished) {
      if (!this.finishShown) {
        this.finishShown = true;
        this.finishModalEl.classList.remove('hidden');
        if (this.finishTitleEl) {
          if (actors?.hasRival) {
            this.finishTitleEl.textContent =
              actors.battleOutcome === 'win'
                ? `YOU WIN! 擊敗 ${actors.rivalName}!`
                : `RIVAL WINS • 敗給 ${actors.rivalName}`;
          } else {
            this.finishTitleEl.textContent = practice ? '練習完成' : 'STAGE COMPLETE!';
          }
        }
        const extraTraffic = actors?.hasTraffic
          ? `<div><span>NEAR MISS</span><strong>${actors.nearMissCount} 次</strong></div>`
          : '';
        const extraBattle = actors?.hasRival
          ? `<div><span>VS ${actors.rivalName}</span><strong>${actors.battleOutcome === 'win' ? 'WIN 🏆' : 'LOSE'}</strong></div>`
          : '';
        this.finishSummaryEl.innerHTML = `
          <div><span>TIME</span><strong>${this.formatTime(tel.lapTime)}</strong></div>
          <div><span>DRIFT SCORE</span><strong>${tel.driftScore.toLocaleString()}</strong></div>
          <div><span>MAX ANGLE</span><strong>${tel.maxDriftAngle.toFixed(1)}°</strong></div>
          <div><span>TOFU WATER</span><strong>${Math.round(tel.waterCup.waterLevel)}%</strong></div>
          ${extraBattle}${extraTraffic}
        `;
      }
    } else if (this.finishShown) {
      this.finishShown = false;
      this.finishModalEl.classList.add('hidden');
    }

    // Render Canvases (stagger secondary 2D canvases to 30Hz to cut CPU/GPU canvas overhead in half!)
    this.drawTachometer(tel);
    if ((this.frameCounter & 1) === 0) {
      this.drawWaterCup(tel);
      this.drawMinimap(carX, carZ, carYaw, actors);
    } else if (this.telemetryVisible) {
      this.drawTelemetry(tel);
    }
  }

  private formatTime(sec: number): string {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const whole = Math.floor(rem);
    const cs = Math.floor((rem - whole) * 100);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  private drawTachometer(tel: CarTelemetry) {
    const ctx = this.tachoCtx;
    const w = this.tachoCanvas.width;
    const h = this.tachoCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.54;
    const r = w * 0.41;

    ctx.clearRect(0, 0, w, h);

    // Outer dark carbon ring
    ctx.beginPath();
    ctx.arc(cx, cy, r + 8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8, 12, 20, 0.88)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();

    const maxRpm = tel.redlineRpm > 9000 ? 12000 : 9000;
    const startAng = Math.PI * 0.78;
    const sweep = Math.PI * 1.44;
    const redStartFrac = tel.redlineRpm / maxRpm;

    // Track arc
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, startAng, startAng + sweep);
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    // Redline zone
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, startAng + sweep * redStartFrac, startAng + sweep);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ef4444';
    ctx.stroke();

    // Active RPM arc
    const rpmFrac = Math.max(0, Math.min(1, tel.rpm / maxRpm));
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, startAng, startAng + sweep * rpmFrac);
    ctx.lineWidth = 8;
    ctx.strokeStyle = tel.rpm >= tel.redlineRpm * 0.94 ? '#ff3b30' : '#f59e0b';
    ctx.stroke();

    // Major ticks (0..9 or 0..12 x1000 RPM)
    const steps = maxRpm / 1000;
    ctx.font = '700 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const a = startAng + sweep * f;
      const isRed = i * 1000 >= tel.redlineRpm;
      const x0 = cx + Math.cos(a) * (r - 14);
      const y0 = cy + Math.sin(a) * (r - 14);
      const x1 = cx + Math.cos(a) * (r - 2);
      const y1 = cy + Math.sin(a) * (r - 2);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineWidth = 2;
      ctx.strokeStyle = isRed ? '#ff4d4f' : '#e2e8f0';
      ctx.stroke();

      const tx = cx + Math.cos(a) * (r - 24);
      const ty = cy + Math.sin(a) * (r - 24);
      ctx.fillStyle = isRed ? '#ff5c5c' : '#cbd5e1';
      ctx.fillText(String(i), tx, ty);
    }

    // Needle (classic AE86 orange-red needle!)
    const na = startAng + sweep * rpmFrac;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(na) * 14, cy - Math.sin(na) * 14);
    ctx.lineTo(cx + Math.cos(na) * (r - 10), cy + Math.sin(na) * (r - 10));
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ff4500';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();

    // Label positioned cleanly in upper dial so it never overlaps GEAR readout
    ctx.fillStyle = 'rgba(226, 232, 240, 0.7)';
    ctx.font = '700 9px ui-sans-serif, sans-serif';
    ctx.fillText(tel.redlineRpm > 9000 ? '4A-GE 20V ×1000' : '4A-GE 16V ×1000', cx, cy - 28);
  }

  private drawWaterCup(tel: CarTelemetry) {
    const ctx = this.cupCtx;
    const w = this.cupCanvas.width;
    const h = this.cupCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const cup = tel.waterCup;
    const topL = 20, topR = w - 20, botL = 28, botR = w - 28;
    const topY = 16, botY = h - 12;

    // Clip to tapered paper cup interior
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(topL, topY);
    ctx.lineTo(topR, topY);
    ctx.lineTo(botR, botY);
    ctx.lineTo(botL, botY);
    ctx.closePath();
    ctx.fillStyle = 'rgba(245, 247, 250, 0.12)';
    ctx.fill();
    ctx.clip();

    // Water surface level & slosh tilt
    const fillFrac = Math.max(0.05, cup.waterLevel / 100);
    const baseWaterY = botY - (botY - topY - 12) * fillFrac;
    const tiltPx = Math.max(-22, Math.min(22, cup.tiltX * 26));
    const surgePx = Math.max(-10, Math.min(10, cup.tiltZ * 10));

    ctx.beginPath();
    ctx.moveTo(0, baseWaterY - tiltPx + surgePx);
    ctx.quadraticCurveTo(w * 0.5, baseWaterY + surgePx * 0.5, w, baseWaterY + tiltPx + surgePx);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = cup.spilling ? 'rgba(248, 113, 113, 0.72)' : 'rgba(56, 189, 248, 0.68)';
    ctx.fill();

    // Shimmer line on water surface
    ctx.beginPath();
    ctx.moveTo(0, baseWaterY - tiltPx + surgePx);
    ctx.lineTo(w, baseWaterY + tiltPx + surgePx);
    ctx.lineWidth = 2;
    ctx.strokeStyle = cup.spilling ? '#fecaca' : '#bae6fd';
    ctx.stroke();
    ctx.restore();

    // Paper cup outline
    ctx.beginPath();
    ctx.moveTo(topL, topY);
    ctx.lineTo(topR, topY);
    ctx.lineTo(botR, botY);
    ctx.lineTo(botL, botY);
    ctx.closePath();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = cup.spilling ? '#f87171' : '#e2e8f0';
    ctx.stroke();
  }

  private drawMinimap(carX: number, carZ: number, carYaw: number, actors?: ActorsHudSnapshot) {
    const ctx = this.mapCtx;
    const w = this.mapCanvas.width;
    const h = this.mapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Blit pre-rendered track spline & hairpins in O(1)!
    ctx.drawImage(this.staticMapCanvas, 0, 0);

    const { scale, ox, oy } = this.mapTransform;
    const minX = this.mapBounds.minX;
    const minZ = this.mapBounds.minZ;
    const toMap = (x: number, z: number): [number, number] => [
      ox + (x - minX) * scale,
      oy + (z - minZ) * scale,
    ];

    // Draw NPC Traffic dots (cyan = downhill slow car, orange = oncoming uphill!)
    if (actors?.npcMarkers && actors.npcMarkers.length > 0) {
      for (const m of actors.npcMarkers) {
        const [nx, ny] = toMap(m.x, m.z);
        ctx.beginPath();
        ctx.arc(nx, ny, 2.4, 0, Math.PI * 2);
        ctx.fillStyle = m.oncoming ? '#fb923c' : '#38bdf8';
        ctx.fill();
      }
    }

    // Draw 1v1 Rival Marker (bright yellow diamond/arrow!)
    if (actors?.rivalPos) {
      const [rx, ry] = toMap(actors.rivalPos.x, actors.rivalPos.z);
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(-actors.rivalPos.yaw);
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(4.5, 4.5);
      ctx.lineTo(-4.5, 4.5);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();
      ctx.restore();
    }

    // Car arrow
    const [cx, cy] = toMap(carX, carZ);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-carYaw);
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ef4444';
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Real-time 240Hz Physics Telemetry:
   * - 4-Wheel Kamm Friction Circles (live Pacejka Fx/Fy force vectors!)
   * - Per-wheel vertical load Fz bars (watch real weight transfer under braking & cornering!)
   * - Slip angles, tire temps, G-force plot & Gutter Hook indicator
   */
  private drawTelemetry(tel: CarTelemetry) {
    const ctx = this.teleCtx;
    const w = this.teleCanvas.width;
    const h = this.teleCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Draw 4 wheels in 2x2 layout (FL, FR, RL, RR)
    const centers = [
      { x: 56, y: 50, label: 'FL' },
      { x: 168, y: 50, label: 'FR' },
      { x: 56, y: 142, label: 'RL' },
      { x: 168, y: 142, label: 'RR' },
    ];

    const maxR = 26;
    for (let i = 0; i < 4; i++) {
      const wheel = tel.wheels[i];
      const c = centers[i];

      // Circle radius scales with current vertical tire load Fz (shows weight transfer live!)
      const loadFrac = Math.min(1.35, wheel.loadFz / 3200);
      const circleR = Math.max(5, maxR * Math.sqrt(Math.max(0.05, loadFrac)));

      // Nominal reference circle
      ctx.beginPath();
      ctx.arc(c.x, c.y, maxR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Dynamic Kamm Friction Circle (cyan if hooked in gutter!)
      ctx.beginPath();
      ctx.arc(c.x, c.y, circleR, 0, Math.PI * 2);
      ctx.fillStyle = wheel.inGutter
        ? 'rgba(34, 211, 238, 0.16)'
        : wheel.skidIntensity > 0.2
          ? 'rgba(251, 146, 60, 0.14)'
          : 'rgba(56, 189, 248, 0.09)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = wheel.inGutter
        ? '#22d3ee'
        : wheel.skidIntensity > 0.25
          ? '#fb923c'
          : '#38bdf8';
      ctx.stroke();

      // Live Pacejka force vector (fx = up/down, fy = left/right)
      const fMax = Math.max(500, wheel.loadFz * Math.max(0.8, wheel.muEffective));
      const nx = Math.max(-1.2, Math.min(1.2, wheel.fy / fMax));
      const ny = Math.max(-1.2, Math.min(1.2, -wheel.fx / fMax));
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x + nx * circleR, c.y + ny * circleR);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = wheel.skidIntensity > 0.25 ? '#f97316' : '#4ade80';
      ctx.stroke();

      // Wheel label, slip angle & Fz readout
      const slipDeg = ((wheel.slipAngle * 180) / Math.PI).toFixed(0);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `${c.label} ${(wheel.loadFz / 1000).toFixed(1)}kN`,
        c.x,
        c.y - maxR - 7
      );
      ctx.fillStyle = wheel.inGutter ? '#22d3ee' : '#94a3b8';
      ctx.font = '500 9px ui-monospace, monospace';
      ctx.fillText(
        wheel.inGutter ? `GUTTER ${Math.round(wheel.gutterForce)}N` : `α:${slipDeg}° ${Math.round(wheel.tireTemp)}°C`,
        c.x,
        c.y + maxR + 11
      );
    }

    // Bottom G-Force & Pitch/Roll Summary
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `LAT ${tel.latG.toFixed(2)}G  LONG ${tel.longG.toFixed(2)}G`,
      12,
      h - 24
    );
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(
      `PITCH ${tel.pitchDeg.toFixed(1)}°  ROLL ${tel.rollDeg.toFixed(1)}°  SAT ${(tel.steerEffective * 45).toFixed(0)}°`,
      12,
      h - 9
    );
  }
}
