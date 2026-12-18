import { TougeTrack } from './track';
import { TrackPoint } from './types';
import { getMapConfig, TougeMapId } from './maps';

// All station numbers here and in the scenery code refer to the original
// eastbound spline. The Blender export has a second ribbon at +10.3..+21.7 m.
const medianOffset = 16;
const sections = [
  [9557, '九龍灣 Kowloon Bay'],
  [8900, '彩虹交匯處 Choi Hung Interchange'],
  [8127, '彩虹邨 Choi Hung Estate'],
  [7137, '鑽石山 Diamond Hill'],
  [6178, '黃大仙 Wong Tai Sin'],
  [5380, '獅子山隧道口 Lion Rock Tunnel'],
  [4162, '龍翔道觀景台 Lung Cheung Lookout'],
  [3150, '呈祥道 Ching Cheung Road'],
  [2391, '蝴蝶谷 Butterfly Valley'],
  [1368, '荔枝角 Lai Chi Kok'],
  [0, '葵涌道 Kwai Chung Road'],
] as const;

export const practiceStarts = [
  { id: 'choi-hung', label: '彩虹交匯處', station: 8980 },
  { id: 'diamond-hill', label: '鑽石山', station: 8015 },
  { id: 'wong-tai-sin', label: '黃大仙中心', station: 7204 },
  { id: 'lion-rock', label: '獅子山隧道口', station: 5970 },
  { id: 'lookout', label: '龍翔道觀景台', station: 5130 },
  { id: 'ching-cheung', label: '呈祥道', station: 3580 },
  { id: 'lai-chi-kok', label: '荔枝角', station: 2140 },
];

export function courseConfig(id: TougeMapId, west: boolean) {
  const base = getMapConfig(id);
  if (id !== 'lungcheung' || !west) return base;
  return {
    ...base,
    nameZh: '龍翔道・西行',
    nameEn: 'KOWLOON BAY → WONG TAI SIN → KWAI CHUNG',
    radarTitle: 'ROUTE 7 • W',
    radarHint: '西行',
    jumpLabel: '黃大仙段',
    jumpSectionMatch: '黃大仙',
    lengthLabel: '9.55 km',
  };
}

export class WestboundRoute7 extends TougeTrack {
  private readonly stations: number[];

  constructor(readonly east: TougeTrack) {
    const source = east.points.filter(p => p.s < 9700).reverse();
    // Reversing array indices alone gives the wrong corner radii and timing.
    // Measure arc length on the offset deck and include its bank in road height.
    const points: TrackPoint[] = source.map(p => ({
      ...p, x: p.x + medianOffset * p.rx, z: p.z + medianOffset * p.rz,
      y: p.y - medianOffset * Math.sin(p.bank),
      fx: -p.fx, fz: -p.fz, rx: -p.rx, rz: -p.rz,
      heading: Math.atan2(-p.fx, p.fz), bank: -p.bank,
      section: sections.find(([min]) => p.s >= min)![1],
      s: 0, isHairpin: false,
    }));
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1], p = points[i];
      p.s = prev.s + Math.hypot(p.x - prev.x, p.z - prev.z);
    }
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
      const angle = b.heading - a.heading;
      points[i].grade = (b.y - a.y) / (b.s - a.s);
      points[i].kappa = Math.atan2(Math.sin(angle), Math.cos(angle)) / (b.s - a.s);
    }
    super({
      ...east.data, name: '龍翔道西行 • Kowloon Bay to Kwai Chung',
      roadHalfWidth: 5.7, guardrailOffset: 5.7, gutterWidth: 0, gutterDepth: 0,
      totalLength: points[points.length - 1].s, startS: 0, finishS: 0, points,
      lamps: east.data.lamps.map(lamp => {
        const p = east.project(lamp.x, lamp.z);
        return { ...lamp, x: lamp.x + 4.3 * p.rx, z: lamp.z + 4.3 * p.rz };
      }),
    });
    this.stations = source.map(p => p.s);
    this.data.startS = this.atStation(9620);
    this.data.finishS = this.atStation(65);
  }

  /** Convert a fixed scenery location to distance along the playable deck. */
  atStation(station: number) {
    let lo = 0, hi = this.stations.length - 1;
    while (hi > lo + 1) {
      const mid = (hi + lo) >> 1;
      if (this.stations[mid] > station) lo = mid;
      else hi = mid;
    }
    const a = this.stations[lo], b = this.stations[hi];
    const t = Math.min(1, Math.max(0, (a - station) / (a - b)));
    return this.points[lo].s + t * (this.points[hi].s - this.points[lo].s);
  }
}
