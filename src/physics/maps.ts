export type TougeMapId = 'akina' | 'irohazaka' | 'myogi';

export interface TougeMapConfig {
  id: TougeMapId;
  nameZh: string;
  nameEn: string;
  shortLabel: string;
  radarTitle: string;
  radarHint: string;
  jumpLabel: string;
  summary: string;
  modelUrl: string;
  dataUrl: string;
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  lampColor: number;
  accentColor: string;
}

export const TOUGE_MAPS: TougeMapConfig[] = [
  {
    id: 'akina',
    nameZh: '秋名山 下坡',
    nameEn: 'MT. AKINA DOWNHILL',
    shortLabel: '秋名山',
    radarTitle: 'AKINA RADAR',
    radarHint: '5 HAIRPINS',
    jumpLabel: '五連髮夾彎',
    summary: '隧道 + 經典五連髮夾彎 + 14cm 水溝蓋',
    modelUrl: '/models/akina_downhill.glb',
    dataUrl: '/data/track_akina.json',
    skyColor: 0x060a14,
    fogColor: 0x080d1a,
    fogDensity: 0.0056,
    lampColor: 0xffa73b,
    accentColor: '#ef4444',
  },
  {
    id: 'irohazaka',
    nameZh: '伊呂波坂 下坡',
    nameEn: 'IROHAZAKA PASS',
    shortLabel: '伊呂波坂',
    radarTitle: 'IROHA RADAR',
    radarHint: '7 HAIRPINS',
    jumpLabel: '七連崖彎',
    summary: '紅葉山壁 + 雙雪崩明隧道 + 七連陡坡髮夾彎',
    modelUrl: '/models/irohazaka_downhill.glb',
    dataUrl: '/data/track_irohazaka.json',
    skyColor: 0x0f0910,
    fogColor: 0x160d14,
    fogDensity: 0.0058,
    lampColor: 0xff8d28,
    accentColor: '#f59e0b',
  },
  {
    id: 'myogi',
    nameZh: '妙義山 夜間峠道',
    nameEn: 'MT. MYOGI NIGHTKIDS',
    shortLabel: '妙義山',
    radarTitle: 'MYOGI RADAR',
    radarHint: 'HIGH-SPEED',
    jumpLabel: '高速髮夾彎',
    summary: '11.4m 寬高速彎 + 紅鐵桁架大橋 + 山體隧道',
    modelUrl: '/models/myogi_touge.glb',
    dataUrl: '/data/track_myogi.json',
    skyColor: 0x070a16,
    fogColor: 0x0a1020,
    fogDensity: 0.0048,
    lampColor: 0xaad8ff,
    accentColor: '#38bdf8',
  },
];

export function getMapConfig(id: TougeMapId): TougeMapConfig {
  return TOUGE_MAPS.find((m) => m.id === id) ?? TOUGE_MAPS[0];
}
