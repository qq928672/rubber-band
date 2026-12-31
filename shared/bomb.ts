import { BOMB, type JamKind } from './config';
import type { Arena } from './arena';
import { lineClear } from './physics';

/** 進行中的干擾事件;seed 讓每次的墨水形狀不同,但各裝置自行繪製 */
export interface Jam { kind: JamKind; /** 被潑墨水的人;煙霧為 -1 */ target: number; left: number; total: number; seed: number }
/** 炸彈傳遞的公開狀態:手機、大螢幕與 AI 都只能看到這些。 */
export interface BombView {
  jam: Jam | null;
  /** 持有者;-1 = 目前沒有人持有(開場、爆炸中、重新抽選) */
  holder: number;
  /** 剩餘秒數;只有最後幾秒公開,其餘時間為 -1 */
  left: number;
  /** 爆炸動畫播放中 */
  boom: boolean;
  lives: number[];
  /** 剛傳出去、暫時不能再接到的玩家 */
  immune: boolean[];
}

/** 貓咪感染的公開狀態 */
export interface CatView {
  /** 誰戴著貓咪頭套 */
  cats: boolean[];
  /** 第幾回合(從 1 起)、共幾回合 */
  round: number; rounds: number;
  /** hide = 大家先跑、hunt = 開抓、gap = 回合結束的停頓 */
  stage: 'hide' | 'hunt' | 'gap';
  /** 這個階段還剩幾秒 */
  left: number;
}
/** 誰正在抓人(炸彈持有者或貓),以及誰不能被拍 */
export interface Tag { hunt: (id: number) => boolean; safe: (id: number) => boolean }
export const tagOf = (bomb: BombView | null, cat: CatView | null): Tag | null => (bomb ? { hunt: (i) => bomb.holder === i, safe: (i) => bomb.immune[i] } : cat ? { hunt: (i) => cat.stage === 'hunt' && cat.cats[i], safe: (i) => cat.stage !== 'hunt' || cat.cats[i] } : null);

interface Spot { x: number; y: number; z: number }
/** 伸手拍得到對方嗎:依距離、面向、高低差與場景遮擋判斷。回傳 0 以上的分數(越小越順手),拍不到為 -1。 */
export function reach(arena: Arena, h: Spot & { yaw: number }, q: Spot, extra = 0): number {
  const dx = q.x - h.x, dz = q.z - h.z, d = Math.hypot(dx, dz);
  if (d > BOMB.passRange + extra || Math.abs(q.y - h.y) > BOMB.passHeight) return -1;
  const dot = d < 0.05 ? 1 : (-Math.sin(h.yaw) * dx - Math.cos(h.yaw) * dz) / d;
  if (dot < Math.cos(BOMB.passAngle)) return -1;
  if (!lineClear(arena, h.x, h.y + 1.05, h.z, q.x, q.y + 1.05, q.z)) return -1;
  return d + (1 - dot) * 1.5;
}
