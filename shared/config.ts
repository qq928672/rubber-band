/** 所有平衡與模擬參數集中於此,改這裡就會同時影響單機、AI 與連線伺服器。 */
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
/** 每幾個 tick 廣播一次狀態快照(2 = 每秒 30 次) */
export const SNAPSHOT_EVERY = 2;

export type Mode = 'solo' | 'duel' | 'ffa';
/** survival = 不限時、最後存活者獲勝;timed = 120 秒計分、可重生;bomb = 炸彈傳遞 */
export type Rules = 'survival' | 'timed' | 'bomb' | 'cat';
/** 位置歷史長度(tick),延遲補償與 AI 反應延遲共用 */
export const HIST = 32;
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

/** 炸彈傳遞的所有參數 */
export const BOMB = {
  /** 整場時間與每人生命 */
  matchSeconds: 120, lives: 3,
  /** 每輪引信長度(隨機),以及最後幾秒才公開倒數 */
  fuseMin: 10, fuseMax: 20, revealSeconds: 5,
  /** 最後幾秒進入緊急警示 */
  alarmSeconds: 2,
  /** 傳出後多久不能再接到 */
  immuneSeconds: 1.5,
  /** 拍擊距離(兩人中心)、左右各幾弧度內算面向對方、可接受的高低差 */
  passRange: 2.35, passAngle: 1.15, passHeight: 1.3,
  /** 伺服器比畫面提示多容許的距離:提示亮起時按下去就該拍得到 */
  passGrace: 0.15,
  /** 延遲補償:最多倒回幾 tick、對方此刻位置最多可超出拍擊距離幾公尺(再遠一律不算) */
  rewindTicks: 20, rewindSlack: 1.7,
  /** 拍擊動作冷卻,以及揮出後持續判定的時間 */
  passCooldown: 0.4, passWindow: 0.2,
  /**
   * 危急加速:持有者的移動倍率。倒數公開前固定為 rushBase(不洩漏剩餘時間),
   * 之後依剩餘秒數在節點間內插,最後一個節點就是上限;一般玩家為 1。
   */
  rushBase: 1.05, rush: [[5, 1.1], [3, 1.15], [1, 1.2]] as [left: number, scale: number][],
  /** 倍率每秒最多改變多少:接到、傳出時都平滑變化 */
  rushRate: 0.3,
  /** 開場與每輪之間的停頓 */
  firstDelay: 0.8, gapSeconds: 0.4,
  /** 爆炸後倒地暈眩(動畫)多久、被炸飛的水平與向上速度 */
  boomSeconds: 2.6, blastSpeed: 9, blastUp: 8.5,
  /** 持有者離線超過幾秒就收回炸彈重新抽選,不扣命 */
  offlineSeconds: 2,
  /** 特效強度(粒子數量與亮度倍率)與本模式音效音量 */
  fx: 1, volume: 1,
};
/** 危急加速的目標倍率;left < 0 = 倒數尚未公開 */
export function rushScale(left: number): number {
  const N = BOMB.rush; if (left < 0 || left > N[0][0]) return BOMB.rushBase;
  for (let i = 1; i < N.length; i++) if (left > N[i][0]) return N[i][1] + ((N[i - 1][1] - N[i][1]) * (left - N[i][0])) / (N[i - 1][0] - N[i][0]);
  return N[N.length - 1][1];
}
/** 貓咪感染的所有參數。拍擊的距離、角度與延遲補償沿用 BOMB */
export const CAT = {
  /** 每回合秒數、第一隻貓戴好頭套前大家先跑的秒數、回合之間的停頓 */
  roundSeconds: { solo: 30, duel: 20, ffa: 30 } as Record<Mode, number>, hideSeconds: 3, gapSeconds: 3,
  /** 回合數:每人輪流當第一隻貓 */
  rounds: { solo: 4, duel: 4, ffa: 4 } as Record<Mode, number>,
  /** 只有一隻貓時、有同伴之後的移動倍率 */
  aloneScale: 1.04, packScale: 0.94,
  /** 貓的拍擊冷卻:比炸彈長,拍空了對方就有機會跑開 */
  slapCooldown: 0.9,
  /** 貓的翻滾冷卻:翻滾就是撲上去,太頻繁會逃不掉 */
  dodgeCooldown: 4,
  /** 剛被感染:戴頭套動不了的秒數 */
  turnSeconds: 1.1,
  /** 撐過一回合、抓到一人的分數 */
  safePoints: 2, catchPoints: 1,
};
/** 炸彈傳遞的隨機干擾事件 */
export type JamKind = 'ink' | 'fog';
export const JAM = {
  /** 開打後幾秒內不觸發、之後每隔幾秒一次(隨機)、抽到墨水的機率(其餘為煙霧) */
  first: 5, everyMin: 15, everyMax: 25, inkChance: 0.5,
  inkMin: 3, inkMax: 4, fogMin: 4, fogMax: 5,
  /** 墨水遮住畫面的比例(每次隨機) */
  inkCoverMin: 0.4, inkCoverMax: 0.6,
  /** 手機煙霧:幾公尺內清楚、幾公尺外幾乎看不見、最濃時的程度 */
  fogNear: 2.5, fogFar: 11.5, fogDensity: 0.96,
  /** 大螢幕煙霧濃度倍率 */
  castFog: 0.6,
  fogIn: 0.9, fogOut: 1.3,
  /** AI 受干擾時看得到的距離、位置判斷誤差(公尺)、轉身變慢;超出視線只能靠滴答聲聽個大概 */
  botInkSight: 4.5, botInkError: 1.1, botFogSight: 5.5, botFogError: 0.9, botTurn: 0.7, botHear: 9, botHearError: 2.2,
};
export interface BombBotTuning {
  /** 看到變化到反應的延遲、決策間隔(秒) */
  reaction: number; think: number; turnSpeed: number;
  /** 追逐積極程度 0~1:影響衝刺、換目標與停頓 */
  chase: number;
  /** 沒面向好就出手、或一時走錯方向的機率 */
  blunder: number;
  /** 被逼近時閃避的機率 */
  dodge: number;
}
export const BOMB_BOTS: Record<Difficulty, BombBotTuning> = {
  easy: { reaction: 0.42, think: 0.34, turnSpeed: 4, chase: 0.35, blunder: 0.24, dodge: 0.25 },
  normal: { reaction: 0.28, think: 0.24, turnSpeed: 5.5, chase: 0.65, blunder: 0.12, dodge: 0.5 },
  hard: { reaction: 0.2, think: 0.17, turnSpeed: 7, chase: 0.95, blunder: 0.05, dodge: 0.72 },
};
export const RULES_LABEL: Record<Rules, string> = { survival: '一般模式', timed: '一般模式', bomb: '炸彈傳遞', cat: '貓咪感染' };
/** 房間的玩法選擇:指定一種、每局隨機,或所有玩法輪流各玩一遍 */
export type Pick = 'survival' | 'bomb' | 'cat' | 'random' | 'each';
export const PLAYLIST: ('survival' | 'bomb' | 'cat')[] = ['survival', 'bomb', 'cat'];
export const PICK_LABEL: Record<Pick, string> = { survival: '一般', bomb: '炸彈', cat: '貓咪', random: '隨機', each: '各玩一遍' };
export const PICK_NOTE: Record<Pick, string> = { survival: '用彈弓互射,只有一條命,活到最後', bomb: '拍人把炸彈傳出去,爆炸時在誰手上就少一命', cat: '被貓拍到就戴上貓咪頭套,一起抓剩下的人', random: '每局開打時才揭曉玩法', each: '一般、炸彈、貓咪各一局' };
export const PICKS = Object.keys(PICK_LABEL) as Pick[];
/** 第 round 局(從 0 起)的玩法;隨機的回傳 null,開打時才決定 */
export const nextRules = (p: Pick, round: number): Rules | null => (p === 'random' ? null : p === 'each' ? PLAYLIST[round % PLAYLIST.length] : p);
export const drawRules = (p: Pick, round: number, rand: () => number = Math.random): Rules => nextRules(p, round) ?? PLAYLIST[Math.floor(rand() * PLAYLIST.length)];

/** 地圖 */
export type MapId = 'desk' | 'bath';
export type MapPick = MapId | 'turn';
export const MAPS: MapId[] = ['bath', 'desk'];
export const MAP_LABEL: Record<MapPick, string> = { desk: '課桌', bath: '浴室', turn: '輪流' };
export const MAP_PICKS: MapPick[] = ['desk', 'bath', 'turn'];
/** 第 round 局(從 0 起)的地圖;輪流 = 每局換一張 */
export const mapFor = (p: MapPick, round: number): MapId => (p === 'turn' ? MAPS[round % MAPS.length] : p);
/** 浴室:泡沫水打滑(加速與煞車剩多少)、水槽水面與判定落水的高度 */
export const BATH = { slipAccel: 0.3, slipDecel: 0.12, water: -1.55, sinkOut: -3 };

export const BOT_NAMES = ['阿原', '小尺', '擦擦', '鉛鉛'];
export const NAME_MAX = 8;

export function cleanName(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e<>&"']/g, '').trim();
  return Array.from(s).slice(0, NAME_MAX).join('') || fallback;
}

/** 後視鏡:追的人在背後這個範圍內才出現(公尺、弧度);解析度與更新頻率刻意壓低,省手機效能 */
export const MIRROR = { range: 10, keep: 2.5, /** 離正前方超過這個角度才算背後 */ side: 1.05, /** 離開條件後再停留的秒數 */ linger: 0.5, /** 水平視角 */ fov: 1.75, hz: 30, hzLow: 20 };
