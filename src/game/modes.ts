import { TougeMapId } from '../physics/maps';

export type GameModeId = 'time-attack' | 'duel-1v1' | 'traffic-run' | 'street-battle' | 'highway-rush';

export interface GameModeConfig {
  id: GameModeId;
  nameZh: string;
  shortLabel: string;
  nameEn: string;
  description: string;
  hasRival: boolean;
  hasTraffic: boolean;
  denseTraffic?: boolean;
  highwayBoost?: boolean;
  preferredMap?: TougeMapId;
  accentColor: string;
}

export interface RivalProfile {
  driverZh: string;
  carName: string;
  teamName: string;
  bodyColor: number;
  accentColor: number;
  style: 'coupe' | 'sedan' | 'hatch';
  /** Rival cornering/pace multiplier (1.0 = competitive street racer) */
  paceFactor: number;
}

export const GAME_MODES: GameModeConfig[] = [
  {
    id: 'time-attack',
    nameZh: '計時獨走',
    shortLabel: '獨走',
    nameEn: 'TIME ATTACK',
    description: '無車純淨山道，專心刷最快圈速與漂移高分',
    hasRival: false,
    hasTraffic: false,
    accentColor: '#38bdf8',
  },
  {
    id: 'duel-1v1',
    nameZh: '1v1 山道對決',
    shortLabel: '1v1 對決',
    nameEn: '1V1 TOUGE BATTLE',
    description: '挑戰 7 條山道專屬頭文字D對手，單挑下坡決勝負',
    hasRival: true,
    hasTraffic: false,
    accentColor: '#ef4444',
  },
  {
    id: 'traffic-run',
    nameZh: '夜間 NPC 車流',
    shortLabel: 'NPC 車流',
    nameEn: 'NIGHT TRAFFIC',
    description: '雙向山道車流（同向慢車 + 對頭上山車燈），擦身閃避賺加分',
    hasRival: false,
    hasTraffic: true,
    accentColor: '#f59e0b',
  },
  {
    id: 'street-battle',
    nameZh: '1v1 + 車流混戰',
    shortLabel: '1v1+車流',
    nameEn: 'STREET BATTLE',
    description: '終極街頭山道戰：同專屬對手 1v1 決鬥，同時閃避雙向 NPC 車流',
    hasRival: true,
    hasTraffic: true,
    accentColor: '#a855f7',
  },
  {
    id: 'highway-rush',
    nameZh: '公路多車穿梭',
    shortLabel: '公路多車',
    nameEn: 'WANGAN HIGHWAY RUSH',
    description: '4 線道灣岸高速 42 部密集 NPC 車陣（貨車＋房車），220 km/h 極限穿插連擊！',
    hasRival: false,
    hasTraffic: true,
    denseTraffic: true,
    highwayBoost: true,
    preferredMap: 'wangan',
    accentColor: '#10b981',
  },
];

export const MAP_RIVALS: Record<TougeMapId, RivalProfile> = {
  akina: {
    driverZh: '高橋啟介',
    carName: 'Mazda RX-7 FD3S',
    teamName: 'RedSuns',
    bodyColor: 0xfacc15, // Iconic Competition Yellow Mica FD3S!
    accentColor: 0x111827,
    style: 'coupe',
    paceFactor: 1.0,
  },
  irohazaka: {
    driverZh: '須藤京一',
    carName: 'Lancer Evo III',
    teamName: 'Emperor',
    bodyColor: 0x1e222b, // Menacing Emperor Black Evo III!
    accentColor: 0xdc2626,
    style: 'sedan',
    paceFactor: 1.03,
  },
  myogi: {
    driverZh: '中里毅',
    carName: 'Skyline GT-R R32',
    teamName: 'NightKids',
    bodyColor: 0x181b22, // Nightkids Black R32!
    accentColor: 0x38bdf8,
    style: 'coupe',
    paceFactor: 1.04,
  },
  akagi: {
    driverZh: '高橋涼介',
    carName: 'Mazda RX-7 FC3S',
    teamName: 'RedSuns',
    bodyColor: 0xf1f5f9, // White Comet of Akagi!
    accentColor: 0xef4444,
    style: 'coupe',
    paceFactor: 1.05,
  },
  usui: {
    driverZh: '真子 & 沙雪',
    carName: 'Nissan Sil80',
    teamName: 'Impact Blue',
    bodyColor: 0x1d4ed8, // Impact Blue Sil80!
    accentColor: 0x38bdf8,
    style: 'coupe',
    paceFactor: 1.02,
  },
  happogahara: {
    driverZh: '館智幸',
    carName: 'Civic Type R EK9',
    teamName: 'Todo School',
    bodyColor: 0xeab308, // Todo School Yellow EK9!
    accentColor: 0x18181b,
    style: 'hatch',
    paceFactor: 1.04,
  },
  tsubaki: {
    driverZh: '乾信司',
    carName: 'AE86 Trueno Coupe',
    teamName: 'Final Stage',
    bodyColor: 0xf8fafc, // Final Stage Panda 2-Door Coupe!
    accentColor: 0x111116,
    style: 'coupe',
    paceFactor: 1.06,
  },
  wangan: {
    driverZh: '朝倉明雄',
    carName: 'Fairlady Devil Z (S30Z)',
    teamName: 'Wangan Midnight',
    bodyColor: 0x1d4ed8, // Midnight Blue Devil Z!
    accentColor: 0x0f172a,
    style: 'coupe',
    paceFactor: 1.15,
  },
  lungcheung: {
    driverZh: '龍翔道車神',
    carName: 'Civic Type R (FK8)',
    teamName: 'Kowloon Midnight',
    bodyColor: 0xf8fafc, // Championship White FK8!
    accentColor: 0xdc2626,
    style: 'hatch',
    paceFactor: 1.12,
  },
  hkisland: {
    driverZh: '銅鑼灣戰神',
    carName: 'Skyline GT-R R34',
    teamName: 'HK Island Night',
    bodyColor: 0x1d4ed8, // Iconic Bayside Blue R34!
    accentColor: 0xf59e0b,
    style: 'coupe',
    paceFactor: 1.06,
  },
};

export function getModeConfig(id: GameModeId): GameModeConfig {
  return GAME_MODES.find((m) => m.id === id) ?? GAME_MODES[0];
}
