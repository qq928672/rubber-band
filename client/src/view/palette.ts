export const TEAM = [0xe4473a, 0x2c7be0, 0x2fa05a, 0xf0b02c];
export const TEAM_CSS = ['#ef5546', '#4b95f5', '#43ba70', '#f5bb3d'];
export const TEAM_NAME = ['紅', '藍', '綠', '黃'];
export type Quality = 'low' | 'mid' | 'high';
/** 道具代表色:光柱、方向標記與效果共用 */
export const ITEM_COLOR: Record<string, number> = { shield: 0x8fdcff, fast: 0xff7fb0, glue: 0xfff0c8, triple: 0xff9a4a, giant: 0xe8604c, bouncy: 0x7ee08a, heal: 0xf2b48a, ghost: 0x9a8cf0, swap: 0xe2b063, mystery: 0xffd55e, stuck: 0xfff0c8 };
export const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
