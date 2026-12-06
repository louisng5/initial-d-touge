export type TougeMapId =
  | 'akina'
  | 'irohazaka'
  | 'myogi'
  | 'akagi'
  | 'usui'
  | 'happogahara'
  | 'tsubaki';

export interface TougeMapConfig {
  id: TougeMapId;
  nameZh: string;
  nameEn: string;
  shortLabel: string;
  lengthLabel: string;
  badge: string;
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
    lengthLabel: '4.05 km',
    badge: '五連髮夾彎',
    radarTitle: 'AKINA RADAR',
    radarHint: '4.05 KM • 5 HP',
    jumpLabel: '五連髮夾彎',
    summary: '隧道 + 雙雪崩棚 + 峽谷橋 + 經典五連髮夾彎與 14cm 水溝蓋',
    modelUrl: '/models/akina_downhill.glb',
    dataUrl: '/data/track_akina.json',
    skyColor: 0x060a14,
    fogColor: 0x080d1a,
    fogDensity: 0.0048,
    lampColor: 0xffa73b,
    accentColor: '#ef4444',
  },
  {
    id: 'irohazaka',
    nameZh: '伊呂波坂 下坡',
    nameEn: 'IROHAZAKA PASS',
    shortLabel: '伊呂波坂',
    lengthLabel: '3.37 km',
    badge: '十連陡崖彎',
    radarTitle: 'IROHA RADAR',
    radarHint: '3.37 KM • 10 HP',
    jumpLabel: '十連崖彎',
    summary: '紅葉山壁 + 三座雪崩明隧道 + 華嚴峽谷大橋 + 十連陡坡髮夾彎',
    modelUrl: '/models/irohazaka_downhill.glb',
    dataUrl: '/data/track_irohazaka.json',
    skyColor: 0x100910,
    fogColor: 0x170d14,
    fogDensity: 0.0050,
    lampColor: 0xff8d28,
    accentColor: '#f59e0b',
  },
  {
    id: 'myogi',
    nameZh: '妙義山 夜間峠道',
    nameEn: 'MT. MYOGI NIGHTKIDS',
    shortLabel: '妙義山',
    lengthLabel: '3.57 km',
    badge: '高速寬道',
    radarTitle: 'MYOGI RADAR',
    radarHint: '3.57 KM • FAST',
    jumpLabel: '高速髮夾彎',
    summary: '11.4m 寬高速峠道 + 雙山體隧道 + 雙紅鐵桁架大橋 + 四組高速髮夾彎',
    modelUrl: '/models/myogi_touge.glb',
    dataUrl: '/data/track_myogi.json',
    skyColor: 0x070a16,
    fogColor: 0x0a1020,
    fogDensity: 0.0042,
    lampColor: 0xaad8ff,
    accentColor: '#38bdf8',
  },
  {
    id: 'akagi',
    nameZh: '赤城山 下坡',
    nameEn: 'MT. AKAGI REDSUNS',
    shortLabel: '赤城山',
    lengthLabel: '3.57 km',
    badge: 'RedSuns主場',
    radarTitle: 'AKAGI RADAR',
    radarHint: '3.57 KM • 6 HP',
    jumpLabel: '赤城髮夾彎',
    summary: '高橋兄弟主場 + 山頂隧道 + 雪崩棚 + 山谷橋 + 六連節奏髮夾彎',
    modelUrl: '/models/akagi_downhill.glb',
    dataUrl: '/data/track_akagi.json',
    skyColor: 0x050d12,
    fogColor: 0x07131a,
    fogDensity: 0.0046,
    lampColor: 0xffdf88,
    accentColor: '#f43f5e',
  },
  {
    id: 'usui',
    nameZh: '碓冰峠 C-121',
    nameEn: 'USUI PASS — C-121',
    shortLabel: '碓冰峠',
    lengthLabel: '3.33 km',
    badge: 'C-121名彎',
    radarTitle: 'USUI RADAR',
    radarHint: '3.33 KM • C-121',
    jumpLabel: '眼鏡橋連彎',
    summary: 'Impact Blue 9.6m 霧峽窄道 + 紅磚眼鏡橋 + 傳奇 C-121 高速右彎',
    modelUrl: '/models/usui_pass.glb',
    dataUrl: '/data/track_usui.json',
    skyColor: 0x050c14,
    fogColor: 0x081620,
    fogDensity: 0.0049,
    lampColor: 0x8be9ff,
    accentColor: '#22d3ee',
  },
  {
    id: 'happogahara',
    nameZh: '八方原 峠道',
    nameEn: 'HAPPOGAHARA TODO SCHOOL',
    shortLabel: '八方原',
    lengthLabel: '3.02 km',
    badge: '東堂塾窄道',
    radarTitle: 'HAPPO RADAR',
    radarHint: '3.02 KM • 7 HP',
    jumpLabel: '七連窄髮夾',
    summary: '東堂塾 9.4m 極窄技術山道 + 盲彎連續 S 彎 + 隧道與七連髮夾彎',
    modelUrl: '/models/happogahara_touge.glb',
    dataUrl: '/data/track_happogahara.json',
    skyColor: 0x0a0816,
    fogColor: 0x100c20,
    fogDensity: 0.0050,
    lampColor: 0xd8d0ff,
    accentColor: '#a855f7',
  },
  {
    id: 'tsubaki',
    nameZh: '箱根 椿線 下坡',
    nameEn: 'TSUBAKI LINE FINAL STAGE',
    shortLabel: '椿線',
    lengthLabel: '4.02 km',
    badge: 'Final Stage',
    radarTitle: 'TSUBAKI RADAR',
    radarHint: '4.02 KM • FINAL',
    jumpLabel: '箱根連髮夾',
    summary: '最終決戰 4.0km 超長山道 + 雙箱根隧道 + 雙海景峽谷大橋 + 七連髮夾彎',
    modelUrl: '/models/tsubaki_line.glb',
    dataUrl: '/data/track_tsubaki.json',
    skyColor: 0x060b14,
    fogColor: 0x0a1322,
    fogDensity: 0.0044,
    lampColor: 0xffc864,
    accentColor: '#eab308',
  },
];

export function getMapConfig(id: TougeMapId): TougeMapConfig {
  return TOUGE_MAPS.find((m) => m.id === id) ?? TOUGE_MAPS[0];
}
