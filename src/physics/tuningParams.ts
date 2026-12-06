export interface PhysicsTuningParams {
  // 1. Steering & Speed-Turn Curve (概念 1：車頭指向)
  crawlRampKmh: number;
  curveLowKmh: number;
  curveHighKmh: number;
  gripTurnLow: number;
  gripTurnHigh: number;
  driftTurnLow: number;
  driftTurnHigh: number;
  maxYawRateCap: number;
  steerInRate: number;
  steerOutRate: number;
  yawTrackRate: number;

  // 2. Lateral Keel & Drift Momentum (概念 2：移動方向 / 漂移慣性)
  keelStiffness: number;
  maxLatG: number;
  driftReleaseDeg: number;
  driftSoften: number;
  hbTurnBonus: number;
  brakeTurnBonus: number;
  hbGripDrop: number;

  // 3. Engine, Braking & Body Feel
  maxAccel: number;
  brakeForce: number;
  handbrakeDrag: number;
  driftScrub: number;
  bodyRollScale: number;
}

export const DEFAULT_TUNING_PARAMS: PhysicsTuningParams = {
  crawlRampKmh: 30,
  curveLowKmh: 35,
  curveHighKmh: 110,
  gripTurnLow: 1.58,
  gripTurnHigh: 0.64,
  driftTurnLow: 1.68,
  driftTurnHigh: 0.54,
  maxYawRateCap: 2.15,
  steerInRate: 12.5,
  steerOutRate: 16.5,
  yawTrackRate: 10.4,

  keelStiffness: 6.6,
  maxLatG: 1.54,
  driftReleaseDeg: 6.3,
  driftSoften: 0.52,
  hbTurnBonus: 0.62,
  brakeTurnBonus: 0.16,
  hbGripDrop: 0.84,

  maxAccel: 6.4,
  brakeForce: 10.6,
  handbrakeDrag: 4.4,
  driftScrub: 0.24,
  bodyRollScale: 0.072,
};

export interface TuningFieldDef {
  key: keyof PhysicsTuningParams;
  group: 'steering' | 'drift' | 'power';
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
  hint: string;
}

export const TUNING_FIELDS: TuningFieldDef[] = [
  // Group 1: Steering & Curve
  {
    key: 'crawlRampKmh',
    group: 'steering',
    label: '起步漸進車速',
    unit: 'km/h',
    min: 5,
    max: 50,
    step: 1,
    decimals: 0,
    hint: '0 到此車速之間由 0% 線性遞增到 100% 轉向力（防極低速原地狂轉）',
  },
  {
    key: 'curveLowKmh',
    group: 'steering',
    label: '低速轉向拐點',
    unit: 'km/h',
    min: 15,
    max: 75,
    step: 1,
    decimals: 0,
    hint: '低於此車速維持「低速轉向力」上限',
  },
  {
    key: 'curveHighKmh',
    group: 'steering',
    label: '高速鎖底車速',
    unit: 'km/h',
    min: 70,
    max: 170,
    step: 1,
    decimals: 0,
    hint: '高於此車速鎖定喺「高速轉向力」下限（唔會再跌）',
  },
  {
    key: 'gripTurnLow',
    group: 'steering',
    label: '低速抓地轉向力',
    unit: 'rad/s',
    min: 0.6,
    max: 3.2,
    step: 0.02,
    decimals: 2,
    hint: '低速唔甩尾時嘅轉向角速度',
  },
  {
    key: 'gripTurnHigh',
    group: 'steering',
    label: '高速抓地轉向力',
    unit: 'rad/s',
    min: 0.2,
    max: 1.5,
    step: 0.02,
    decimals: 2,
    hint: '高速（鎖底後）唔甩尾時嘅轉向角速度',
  },
  {
    key: 'driftTurnLow',
    group: 'steering',
    label: '低速漂移轉向力',
    unit: 'rad/s',
    min: 0.6,
    max: 3.2,
    step: 0.02,
    decimals: 2,
    hint: '低速（髮夾彎）漂移中嘅車頭轉向力',
  },
  {
    key: 'driftTurnHigh',
    group: 'steering',
    label: '高速漂移轉向力',
    unit: 'rad/s',
    min: 0.2,
    max: 1.5,
    step: 0.02,
    decimals: 2,
    hint: '高速（鎖底後）漂移中嘅車頭轉向力',
  },
  {
    key: 'maxYawRateCap',
    group: 'steering',
    label: '最大角速度硬上限',
    unit: 'rad/s',
    min: 1.2,
    max: 4.0,
    step: 0.05,
    decimals: 2,
    hint: '就算同時拉手煞車+踩brake，車身旋轉都唔會超過此值',
  },
  {
    key: 'steerInRate',
    group: 'steering',
    label: '入彎撳鍵靈敏度',
    unit: '/s',
    min: 4,
    max: 24,
    step: 0.5,
    decimals: 1,
    hint: '撳 A/D 時方向盤反應快慢',
  },
  {
    key: 'steerOutRate',
    group: 'steering',
    label: '放鍵回正速度',
    unit: '/s',
    min: 6,
    max: 30,
    step: 0.5,
    decimals: 1,
    hint: '放開 A/D 後車頭鎖直速度',
  },
  {
    key: 'yawTrackRate',
    group: 'steering',
    label: '車頭轉向跟手度',
    unit: '/s',
    min: 4,
    max: 20,
    step: 0.2,
    decimals: 1,
    hint: '越大越即時、越細越似大船慣性',
  },

  // Group 2: Lateral Grip & Drift
  {
    key: 'keelStiffness',
    group: 'drift',
    label: '龍骨咬地剛度',
    unit: '',
    min: 2.0,
    max: 12.0,
    step: 0.1,
    decimals: 1,
    hint: '越高＝移動方向越快跟住車頭轉；越低＝橫移慣性越滑',
  },
  {
    key: 'maxLatG',
    group: 'drift',
    label: '最大橫向過彎 G 力',
    unit: 'G',
    min: 0.8,
    max: 2.4,
    step: 0.02,
    decimals: 2,
    hint: '決定彎中極限過彎速度（越高越咬地、越低越早推向外牆）',
  },
  {
    key: 'driftReleaseDeg',
    group: 'drift',
    label: '起甩門檻角度',
    unit: '°',
    min: 2.0,
    max: 20.0,
    step: 0.5,
    decimals: 1,
    hint: '側滑角超過幾多度先開始放鬆龍骨進入漂移',
  },
  {
    key: 'driftSoften',
    group: 'drift',
    label: '漂移中放鬆滑度',
    unit: '',
    min: 0.1,
    max: 0.85,
    step: 0.02,
    decimals: 2,
    hint: '越大＝進入漂移後車尾越容易持續橫滑',
  },
  {
    key: 'hbTurnBonus',
    group: 'drift',
    label: '手煞車轉向加成',
    unit: '×',
    min: 0.0,
    max: 1.4,
    step: 0.02,
    decimals: 2,
    hint: '撳 Space 時額外增加嘅車頭甩頭力',
  },
  {
    key: 'brakeTurnBonus',
    group: 'drift',
    label: '踩 Brake 入彎加成',
    unit: '×',
    min: 0.0,
    max: 0.8,
    step: 0.02,
    decimals: 2,
    hint: '踩 S 帶煞入彎（Trail-braking）嘅額外轉向力',
  },
  {
    key: 'hbGripDrop',
    group: 'drift',
    label: '手煞車放滑比例',
    unit: '',
    min: 0.3,
    max: 0.95,
    step: 0.02,
    decimals: 2,
    hint: '撳 Space 時龍骨橫向抓地力下降幾多',
  },

  // Group 3: Power, Braking & Body
  {
    key: 'maxAccel',
    group: 'power',
    label: '加速推力 (Stock)',
    unit: 'm/s²',
    min: 3.5,
    max: 12.0,
    step: 0.1,
    decimals: 1,
    hint: '沿車頭方向嘅推進加速度（Group A 自動再 ×1.28）',
  },
  {
    key: 'brakeForce',
    group: 'power',
    label: '煞車制動力',
    unit: 'm/s²',
    min: 5.0,
    max: 18.0,
    step: 0.2,
    decimals: 1,
    hint: '踩 S 嘅減速力道',
  },
  {
    key: 'handbrakeDrag',
    group: 'power',
    label: '手煞車減速阻力',
    unit: 'm/s²',
    min: 1.0,
    max: 10.0,
    step: 0.2,
    decimals: 1,
    hint: '拉 Space 時嘅車速衰減',
  },
  {
    key: 'driftScrub',
    group: 'power',
    label: '橫滑掉速阻力',
    unit: '',
    min: 0.0,
    max: 0.6,
    step: 0.02,
    decimals: 2,
    hint: '橫移漂移時消耗車速嘅幅度',
  },
  {
    key: 'bodyRollScale',
    group: 'power',
    label: '過彎車身外傾幅度',
    unit: '',
    min: 0.0,
    max: 0.16,
    step: 0.004,
    decimals: 3,
    hint: '轉右向左傾、轉左向右傾嘅車身側傾程度',
  },
];

const STORAGE_KEY = 'initial_d_touge_tuning_v1';

export function cloneDefaultTuning(): PhysicsTuningParams {
  return { ...DEFAULT_TUNING_PARAMS };
}

export function sanitizeTuning(raw: Partial<PhysicsTuningParams>): PhysicsTuningParams {
  const out = cloneDefaultTuning();
  for (const field of TUNING_FIELDS) {
    const val = raw[field.key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[field.key] = Math.max(field.min, Math.min(field.max, val));
    }
  }
  return out;
}

export function loadSavedTuning(): PhysicsTuningParams {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return cloneDefaultTuning();
    return sanitizeTuning(JSON.parse(text) as Partial<PhysicsTuningParams>);
  } catch {
    return cloneDefaultTuning();
  }
}

export function saveTuning(params: PhysicsTuningParams) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(params));
  } catch {
    // ignore quota errors
  }
}
