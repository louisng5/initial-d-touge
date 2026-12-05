import { TrackData, TrackPoint, TrackProjection } from './types';

export interface SurfaceQuery {
  groundY: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  surface: 'asphalt' | 'gutter' | 'shoulder';
  mu: number;
  inGutter: boolean;
  gutterSide: number;       // -1 left, +1 right, 0 none
  gutterWallForceDirX: number; // unit vector pushing tire INWARD away from gutter outer curb wall
  gutterWallForceDirZ: number;
  gutterPenetration: number;   // > 0 when tire presses against outer vertical wall of gutter trough
  lateralOffset: number;
}

export class TougeTrack {
  public readonly data: TrackData;
  public readonly points: TrackPoint[];

  constructor(data: TrackData) {
    this.data = data;
    this.points = data.points;
  }

  public getStartPose(): { x: number; y: number; z: number; yaw: number } {
    const p = this.sampleAtS(this.data.startS);
    // Heading in track_data: 0 => +Y in Blender => -Z in Three.js!
    // In Three.js: forward = (-sin(yaw), 0, -cos(yaw))
    // Wait: let's match track_data fx, fz directly:
    // fx = sin(heading), fz = -cos(heading)
    // With Three.js car local forward = (0, 0, -1):
    // Rotating (0,0,-1) around Y by yaw gives (-sin(yaw), 0, -cos(yaw)).
    // So to match (fx, fz) = (sin(h), -cos(h)), we set yaw = -heading!
    return {
      x: p.centerX,
      y: p.elevationY + 0.52,
      z: p.centerZ,
      yaw: -Math.atan2(p.fx, -p.fz),
    };
  }

  public sampleAtS(s: number): TrackProjection {
    const pts = this.points;
    if (s <= pts[0].s) return this.makeProjection(0, 0, pts[0], pts[0], 0);
    const last = pts.length - 1;
    if (s >= pts[last].s) return this.makeProjection(last, 0, pts[last], pts[last], 0);

    // Binary search by arc length s
    let lo = 0;
    let hi = last;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].s <= s) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const denom = Math.max(1e-5, b.s - a.s);
    const t = (s - a.s) / denom;
    return this.makeProjection(lo, t, a, b, 0);
  }

  /**
   * Project world (x, z) onto the Akina spline. Uses local window around `hintIndex` for O(1)
   * speed at 240Hz, falling back to full search if car jumped/teleported.
   */
  public project(x: number, z: number, hintIndex = -1): TrackProjection {
    const pts = this.points;
    const n = pts.length;

    let bestIdx = 0;
    let bestDistSq = Infinity;

    const searchRange = (start: number, end: number) => {
      const s0 = Math.max(0, start);
      const s1 = Math.min(n - 1, end);
      for (let i = s0; i <= s1; i++) {
        const dx = x - pts[i].x;
        const dz = z - pts[i].z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    };

    if (hintIndex >= 0 && hintIndex < n) {
      // ±14 samples (~28m) prevents jumping across a tight hairpin apex to the opposite leg!
      searchRange(hintIndex - 14, hintIndex + 14);
      if (bestDistSq > 400) {
        bestDistSq = Infinity;
        searchRange(0, n - 1);
      }
    } else {
      searchRange(0, n - 1);
    }

    // Refine along adjacent segments [bestIdx-1, bestIdx] and [bestIdx, bestIdx+1]
    let segIdx = bestIdx;
    let segT = 0;
    let minSegDistSq = Infinity;

    for (const candidate of [bestIdx - 1, bestIdx]) {
      if (candidate < 0 || candidate >= n - 1) continue;
      const a = pts[candidate];
      const b = pts[candidate + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz;
      const t = abLenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / abLenSq)) : 0;
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < minSegDistSq) {
        minSegDistSq = d2;
        segIdx = candidate;
        segT = t;
      }
    }

    const a = pts[segIdx];
    const b = pts[Math.min(n - 1, segIdx + 1)];
    const cx = a.x + (b.x - a.x) * segT;
    const cz = a.z + (b.z - a.z) * segT;
    const rx = a.rx + (b.rx - a.rx) * segT;
    const rz = a.rz + (b.rz - a.rz) * segT;
    const rLen = Math.hypot(rx, rz) || 1;
    const latOffset = ((x - cx) * rx + (z - cz) * rz) / rLen;

    return this.makeProjection(segIdx, segT, a, b, latOffset);
  }

  private makeProjection(
    idx: number,
    t: number,
    a: TrackPoint,
    b: TrackPoint,
    lateralOffset: number
  ): TrackProjection {
    const lerp = (u: number, v: number) => u + (v - u) * t;
    const fxRaw = lerp(a.fx, b.fx);
    const fzRaw = lerp(a.fz, b.fz);
    const fLen = Math.hypot(fxRaw, fzRaw) || 1;
    const fx = fxRaw / fLen;
    const fz = fzRaw / fLen;

    const rxRaw = lerp(a.rx, b.rx);
    const rzRaw = lerp(a.rz, b.rz);
    const rLen = Math.hypot(rxRaw, rzRaw) || 1;
    const rx = rxRaw / rLen;
    const rz = rzRaw / rLen;

    const bank = lerp(a.bank, b.bank);
    const centerY = lerp(a.y, b.y);
    const bankDy = -lateralOffset * Math.sin(bank);

    return {
      index: idx,
      s: lerp(a.s, b.s),
      centerX: lerp(a.x, b.x),
      centerY,
      centerZ: lerp(a.z, b.z),
      fx,
      fz,
      rx,
      rz,
      lateralOffset,
      elevationY: centerY + bankDy,
      grade: lerp(a.grade, b.grade),
      bank,
      kappa: lerp(a.kappa, b.kappa),
      gutter: t < 0.5 ? a.gutter : b.gutter,
      section: t < 0.5 ? a.section : b.section,
      isHairpin: a.isHairpin || b.isHairpin,
    };
  }

  /**
   * Exact road & gutter surface query for a single wheel contact point (x, z).
   * Matches Blender's `build_akina_track.py` road crown, banking, and recessed drainage gutter!
   */
  public queryWheelSurface(x: number, z: number, hintIndex = -1): SurfaceQuery {
    const proj = this.project(x, z, hintIndex);
    const { roadHalfWidth, gutterWidth, gutterDepth } = this.data;
    const lat = proj.lateralOffset;
    const absLat = Math.abs(lat);
    const side = lat >= 0 ? 1 : -1;

    // Road normal from grade (along forward) and bank (along right)
    // elevation = centerY + grade*ds - bank*dlat
    // => tangentF = (fx, grade, fz), tangentR = (rx, -sin(bank), rz)
    // normal = normalize(cross(tangentR, tangentF))? Let's compute directly:
    // y(s, l) = grade*s - sin(bank)*l => n = normalize(-grade*F + sin(bank)*R + Y)
    const sb = Math.sin(proj.bank);
    const nxRaw = -proj.grade * proj.fx + sb * proj.rx;
    const nyRaw = 1.0;
    const nzRaw = -proj.grade * proj.fz + sb * proj.rz;
    const nLen = Math.hypot(nxRaw, nyRaw, nzRaw) || 1;
    const normalX = nxRaw / nLen;
    const normalY = nyRaw / nLen;
    const normalZ = nzRaw / nLen;

    let groundY = proj.elevationY;
    let surface: 'asphalt' | 'gutter' | 'shoulder' = 'asphalt';
    let mu = 1.02; // High-grip night touge tarmac
    let inGutter = false;
    let gutterPenetration = 0;
    let gutterWallForceDirX = 0;
    let gutterWallForceDirZ = 0;

    if (absLat <= roadHalfWidth) {
      // Subtle road crown matching Blender mesh (+0.025m at center)
      const u = absLat / roadHalfWidth;
      groundY += 0.025 * (1 - u * u);
      surface = 'asphalt';
      mu = 1.02;
    } else if (absLat <= roadHalfWidth + gutterWidth) {
      const isRecessedGutter = proj.gutter === side;
      if (isRecessedGutter) {
        // Inside an active Mt. Akina hairpin drainage gutter!
        const distIntoGutter = absLat - roadHalfWidth;
        // Smooth trough drop profile (6cm bevel on edges)
        if (distIntoGutter < 0.06) {
          groundY -= gutterDepth * (distIntoGutter / 0.06);
        } else if (distIntoGutter > gutterWidth - 0.06) {
          groundY -= gutterDepth * ((gutterWidth - distIntoGutter) / 0.06);
        } else {
          groundY -= gutterDepth;
        }
        surface = 'gutter';
        mu = 0.88; // Concrete trough bottom
        inGutter = true;

        // Gutter Hook Physics (水溝蓋跑法):
        // When centrifugal force pushes the wheel toward the outer wall of the trough
        // (i.e., toward the road centerline if turning inward, wait — think carefully!):
        // Suppose turning LEFT (gutter = -1, on the LEFT inside edge, lat in [-5.28, -4.60]).
        // Centrifugal force tries to push the car RIGHT (toward outside of corner, +right = +lat)!
        // That means the tire sidewall hooks against the INNER-ROAD LIP of the gutter at lat = -4.60!
        // Look at the real Initial D physics of Gutter Hook:
        // The tire drops DOWN into the recessed trough on the inside of the turn.
        // As centrifugal force tries to slide the tire OUTWARD (back toward the road centerline,
        // away from the apex), the vertical lip at `|lat| = roadHalfWidth` CATCHES the tire sidewall
        // and pulls the car INWARD (toward `side * right`)!
        // Let's double check! YES!! That's literally how Takumi's Mizootoshi (Gutter Hook) works:
        // - Left hairpin -> gutter is on the LEFT (`side = -1`).
        // - Car drops left tires into gutter (`lat ~ -4.95`).
        // - Centrifugal force pushes car RIGHT (`+right`, increasing `lat` toward `-4.60`).
        // - The vertical step between the gutter floor (-0.14m) and road edge (-4.60m) hooks the
        //   tire's RIGHT sidewall and pushes the tire LEFT (`-right` = `side * right`), creating
        //   extra centripetal force toward the apex!!
        const distToRoadLip = absLat - roadHalfWidth; // 0 at road lip, gutterWidth at outer curb
        // Hook engages when tire is seated inside trough near the road-edge step (0.04m .. 0.45m)
        const hookZone = Math.max(0, Math.min(1, (0.48 - distToRoadLip) / 0.36));
        gutterPenetration = hookZone;
        // Force direction pulls tire INWARD toward the hairpin apex (same sign as `side`)
        gutterWallForceDirX = side * proj.rx;
        gutterWallForceDirZ = side * proj.rz;
      } else {
        groundY -= 0.025;
        surface = 'shoulder';
        mu = 0.84;
      }
    } else {
      // Shoulder between gutter and guardrail (dusty gravel/concrete)
      groundY += 0.03;
      surface = 'shoulder';
      mu = 0.72;
    }

    return {
      groundY,
      normalX,
      normalY,
      normalZ,
      surface,
      mu,
      inGutter,
      gutterSide: inGutter ? side : 0,
      gutterWallForceDirX,
      gutterWallForceDirZ,
      gutterPenetration,
      lateralOffset: lat,
    };
  }
}
