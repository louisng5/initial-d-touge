export type TougeMapId =
  | 'akina'
  | 'irohazaka'
  | 'myogi'
  | 'akagi'
  | 'usui'
  | 'happogahara'
  | 'tsubaki'
  | 'wangan'
  | 'lungcheung'
  | 'hkisland';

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
  jumpSectionMatch?: string;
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
    lengthLabel: '3.21 km',
    badge: '五連髮夾彎',
    radarTitle: 'AKINA RADAR',
    radarHint: '3.21 KM • 5 HP',
    jumpLabel: '五連髮夾彎',
    summary: '彎道隧道 + 漸縮半徑彎 + S型煞車變線 + 經典五連髮夾彎與 14cm 水溝蓋',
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
    lengthLabel: '3.14 km',
    badge: '十連陡崖彎',
    radarTitle: 'IROHA RADAR',
    radarHint: '3.14 KM • 10 HP',
    jumpLabel: '十連崖彎',
    summary: '紅葉崖壁 + 急煞98°崖彎 + 彎道明隧道 + 十連陡坡髮夾彎',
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
    lengthLabel: '2.80 km',
    badge: '高速長漂移',
    radarTitle: 'MYOGI RADAR',
    radarHint: '2.80 KM • FAST',
    jumpLabel: '高速髮夾彎',
    summary: '11.4m 寬高速山道 + 122°長漂移彎 + 雙彎道隧道 + 雙紅鐵大橋',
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
    lengthLabel: '2.83 km',
    badge: 'RedSuns主場',
    radarTitle: 'AKAGI RADAR',
    radarHint: '2.83 KM • 6 HP',
    jumpLabel: '赤城髮夾彎',
    summary: '高低速不對稱 S 彎 + 108°直角盲彎 + 彎道隧道 + 六連節奏髮夾彎',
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
    lengthLabel: '2.86 km',
    badge: 'C-121名彎',
    radarTitle: 'USUI RADAR',
    radarHint: '2.86 KM • C-121',
    jumpLabel: '眼鏡橋連彎',
    summary: 'Impact Blue 9.6m 無休止連續急彎 + 眼鏡橋 + 傳奇 C-121 116°高速漂移',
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
    lengthLabel: '2.56 km',
    badge: '東堂塾窄道',
    radarTitle: 'HAPPO RADAR',
    radarHint: '2.56 KM • 7 HP',
    jumpLabel: '七連窄髮夾',
    summary: '東堂塾 9.4m 極窄連續盲彎 S 變線 + 112°重煞肘彎 + 七連髮夾彎',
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
    lengthLabel: '3.30 km',
    badge: 'Final Stage',
    radarTitle: 'TSUBAKI RADAR',
    radarHint: '3.30 KM • FINAL',
    jumpLabel: '箱根連髮夾',
    summary: '最終決戰全彎種大雜燴：漸縮彎 + 雙彎道隧道 + 118°長漂 + 七連髮夾',
    modelUrl: '/models/tsubaki_line.glb',
    dataUrl: '/data/track_tsubaki.json',
    skyColor: 0x060b14,
    fogColor: 0x0a1322,
    fogDensity: 0.0044,
    lampColor: 0xffc864,
    accentColor: '#eab308',
  },
  {
    id: 'wangan',
    nameZh: '灣岸高速 4線道',
    nameEn: 'WANGAN EXPRESSWAY C1',
    shortLabel: '灣岸高速',
    lengthLabel: '5.25 km',
    badge: '4線道多車',
    radarTitle: 'WANGAN RADAR',
    radarHint: '5.25 KM • 4-LANE',
    jumpLabel: 'C1 高速彎',
    summary: '18m 寬 4 線道東京首都高 + 海底隧道 + 彩虹大橋 + 220km/h 穿插多車流',
    modelUrl: '/models/wangan_expressway.glb',
    dataUrl: '/data/track_wangan.json',
    skyColor: 0x050914,
    fogColor: 0x070e1d,
    fogDensity: 0.0030,
    lampColor: 0xdbeafe,
    accentColor: '#10b981',
  },
  {
    id: 'lungcheung',
    nameZh: '香港 龍翔道 (7號幹線全段)',
    nameEn: 'HK ROUTE 7 • KWAI CHUNG → LUNG CHEUNG → KWUN TONG',
    shortLabel: '龍翔道 HK',
    lengthLabel: '12.8 km',
    badge: '實景12.8km全段',
    radarTitle: 'HK ROUTE 7',
    radarHint: '12.8 KM • 3-LANE',
    jumpLabel: '獅子山/黃大仙段',
    jumpSectionMatch: '獅子山',
    summary: '12.8 km 真實 OSM 全段 7 號幹線（葵涌道→呈祥道→龍翔道→觀塘道）＋實景九龍大廈，穿梭紅的、小巴與雙層九巴！',
    modelUrl: '/models/hk_lungcheung.glb',
    dataUrl: '/data/track_lungcheung.json',
    skyColor: 0x090b16,
    fogColor: 0x101322,
    fogDensity: 0.0024,
    lampColor: 0xffa73b,
    accentColor: '#ef4444',
  },
  {
    id: 'hkisland',
    nameZh: '香港島 中環→灣仔→銅鑼灣',
    nameEn: 'HK ISLAND • CENTRAL → WAN CHAI → CAUSEWAY BAY',
    shortLabel: '港島小路 HK',
    lengthLabel: '4.54 km',
    badge: '實景小路+霓虹',
    radarTitle: 'HK ISLAND',
    radarHint: '4.54 KM • STREETS',
    jumpLabel: '灣仔駱克道小路',
    jumpSectionMatch: '駱克道',
    summary: '4.54 km 真實 OSM 港島街景＋小路（畢打街→皇后大道中→下亞厘畢道→中銀→大王東街→莊士敦道電車路→駱克道霓虹→銅鑼灣 SOGO 圓形天橋）！',
    modelUrl: '/models/hk_island.glb',
    dataUrl: '/data/track_hkisland.json',
    skyColor: 0x080c18,
    fogColor: 0x101628,
    fogDensity: 0.0026,
    lampColor: 0xffb347,
    accentColor: '#f59e0b',
  },
];

export function getMapConfig(id: TougeMapId): TougeMapConfig {
  return TOUGE_MAPS.find((m) => m.id === id) ?? TOUGE_MAPS[0];
}
