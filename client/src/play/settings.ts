import type { MapPick, Pick } from '../../../shared/config';

export interface Settings { name: string; /** 單人的玩法選擇 */ pick: Pick; /** 地圖選擇 */ map: MapPick; sens: number; assist: boolean; sfx: number; music: number; quality: 'auto' | 'low' | 'mid' | 'high'; fps: boolean; shake: boolean; leftFire: boolean; /** 被追時顯示後視鏡 */ mirror: boolean; difficulty: 'easy' | 'normal' | 'hard' }
const KEY = 'rubber-fight-settings';
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const base: Settings = { name: '', pick: 'survival', map: 'turn', sens: 1, assist: true, sfx: 0.8, music: 0.35, quality: 'auto', fps: false, shake: !reduce, leftFire: true, mirror: true, difficulty: 'normal' };
export const settings: Settings = (() => { try { return { ...base, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) }; } catch { return { ...base }; } })();
export function save(): void { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* 無痕模式 */ } }
export const isTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
export function pickQuality(): 'low' | 'mid' | 'high' {
  const f = new URLSearchParams(location.search).get('quality'); if (f === 'low' || f === 'mid' || f === 'high') return f;
  if (settings.quality !== 'auto') return settings.quality;
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return isTouch && (mem <= 3 || navigator.hardwareConcurrency <= 4) ? 'low' : 'mid';
}
