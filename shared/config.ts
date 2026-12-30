/** 所有平衡與模擬參數集中於此,改這裡就會同時影響單機、AI 與連線伺服器。 */
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
/** 每幾個 tick 廣播一次狀態快照(2 = 每秒 30 次) */
export const SNAPSHOT_EVERY = 2;

export type Mode = 'solo' | 'duel' | 'ffa';
/** survival = 不限時、最後存活者獲勝;timed = 120 秒計分、可重生 */
export type Rules = 'survival' | 'timed';
export const DEFAULT_RULES: Rules = 'survival';
export type Difficulty = 'easy' | 'normal' | 'hard';

export const BAL = {
  /** 存活制每人幾條命 */
  lives: 1,
  /** 存活制中離線超過幾秒視為出局 */
  forfeitSeconds: 15,
  /** 分出勝負後的收尾秒數 */
  endSeconds: 1.6,

  matchSeconds: 120,
  countdownSeconds: 3,
  /** 最後幾秒進入「下課鐘響」 */
  bellSeconds: 20,

  maxHp: 100,
  minDamage: 10,
  maxDamage: 35,
  maxChargeSeconds: 0.8,
  fireCooldown: 0.35,
  bellFireCooldown: 0.2,
  dodgeCooldown: 2,
  dodgeSeconds: 0.3,
  dodgeInvuln: 0.27,
  dodgeSpeed: 13.5,
  respawnSeconds: 2,
  respawnProtect: 1.5,
  koPoints: 1,
  bellKoPoints: 2,
  /** 被打落桌面時,幾秒內的最後攻擊者可得分 */
  fallCreditSeconds: 5,

  moveSpeed: 6.4,
  chargeMoveScale: 0.74,
  accel: 46,
  decel: 34,

  bandMinSpeed: 17,
  bandMaxSpeed: 42,
  bandGravity: 4.2,
  bandDrag: 0.12,
  bandRadius: 0.14,
  bandLife: 2.6,
  maxBounces: 2,
  bounceSpeed: 0.8,
  bounceDamage: 0.72,

  knockMin: 4.5,
  knockMax: 12.5,
  knockDecay: 5.2,
  /** 擊退速度超過此值才可能被推出桌緣缺口 */
  edgeBreakSpeed: 3.6,

  /** 可自動踏上的高低差(簿本階梯每階 0.5) */
  stepUp: 0.6,

  playerRadius: 0.45,
  playerHitRadius: 0.52,
  playerHeight: 1.72,
  eyeHeight: 1.42,
  gravity: 26,

  /** 延遲補償上限(tick) */
  maxRewindTicks: 12,
} as const;

/** 現場道具。順序即網路代號,新增時加在 mystery 之前並補上下方說明。 */
export const ITEM_KINDS = ['shield', 'fast', 'glue', 'triple', 'giant', 'bouncy', 'heal', 'ghost', 'swap', 'mystery'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
/** 實際生效的效果;stuck 只會由抽抽樂抽到 */
export type ItemEffect = Exclude<ItemKind, 'mystery'> | 'stuck';
/** 特殊橡皮筋:0 一般 1 三連發 2 特大號 3 超級彈力 */
export type Ammo = 0 | 1 | 2 | 3;

export const ITEMS = {
  /** 開打後幾秒出現第一個、之後每隔幾秒最多補一個;max = 場上同時存在上限(刻意壓低,避免混亂) */
  first: 2, every: 8,
  /** 空投從天而降的秒數;落地前吃不到 */
  fallSeconds: 3.6,
  max: { solo: 2, duel: 1, ffa: 2 } as Record<Mode, number>,
  pickRadius: 0.95,
  weight: { shield: 1, fast: 1.2, glue: 0.9, triple: 1.1, giant: 1.1, bouncy: 0.9, heal: 1.1, ghost: 0.9, swap: 0.7, mystery: 1.5 } as Record<ItemKind, number>,
  shieldSeconds: 3, fastSeconds: 5, fastScale: 1.4, slowSeconds: 3.5, slowScale: 0.55, ghostSeconds: 5, heal: 35,
  tripleShots: 3, tripleSpread: 0.1, tripleDamage: 0.6,
  giantShots: 2, giantDamage: 1.35, giantKnock: 1.8, giantRadius: 0.36,
  bouncyShots: 4, bouncyBounces: 6, bouncySpeed: 0.97,
  /** AI 看得見隱形對手的距離 */
  ghostSpotRange: 5,
};
export const ITEM_INFO: Record<ItemKind | 'stuck', { name: string; tip: string }> = {
  shield: { name: '護貝膜', tip: '無敵 3 秒' }, fast: { name: '跳跳糖', tip: '跑得更快' }, glue: { name: '強力膠', tip: '其他人都變慢' },
  triple: { name: '三連發', tip: '接下來 3 發變三條' }, giant: { name: '特大號', tip: '接下來 2 發又大又重' }, bouncy: { name: '超級彈力', tip: '接下來 4 發彈個不停' },
  heal: { name: 'OK 繃', tip: '回復 35 體力' }, ghost: { name: '隱形墨水', tip: '隱形 5 秒,出手就現形' }, swap: { name: '換座位', tip: '和一名對手互換位置' },
  mystery: { name: '抽抽樂', tip: '好壞看運氣' }, stuck: { name: '踩到膠水', tip: '手氣不好,自己變慢' },
};

export interface BotTuning {
  /** 看到變化到做出反應的延遲(秒) */
  reaction: number;
  /** 瞄準誤差(弧度) */
  aimError: number;
  /** 決策間隔(秒) */
  think: number;
  turnSpeed: number;
  dodgeChance: number;
  bankShotChance: number;
  lead: number;
  chargeMin: number;
  /** 兩次出手之間的停頓(秒) */
  restMin: number;
  restMax: number;
}

export const BOTS: Record<Difficulty, BotTuning> = {
  easy: { reaction: 0.42, aimError: 0.1, think: 0.34, turnSpeed: 3.2, dodgeChance: 0.18, bankShotChance: 0.1, lead: 0.4, chargeMin: 0.25, restMin: 0.7, restMax: 1.6 },
  normal: { reaction: 0.28, aimError: 0.055, think: 0.22, turnSpeed: 4.6, dodgeChance: 0.42, bankShotChance: 0.3, lead: 0.75, chargeMin: 0.3, restMin: 0.35, restMax: 1.0 },
  hard: { reaction: 0.2, aimError: 0.03, think: 0.15, turnSpeed: 6.2, dodgeChance: 0.66, bankShotChance: 0.5, lead: 0.95, chargeMin: 0.35, restMin: 0.15, restMax: 0.55 },
};

export const MODE_INFO: Record<Mode, { label: string; seats: number; humans: number }> = {
  solo: { label: '單人練習', seats: 4, humans: 1 },
  duel: { label: '雙人對戰', seats: 2, humans: 2 },
  ffa: { label: '四人混戰', seats: 4, humans: 4 },
};

export const BOT_NAMES = ['阿原', '小尺', '擦擦', '鉛鉛'];
export const NAME_MAX = 8;

export function cleanName(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e<>&"']/g, '').trim();
  return Array.from(s).slice(0, NAME_MAX).join('') || fallback;
}
