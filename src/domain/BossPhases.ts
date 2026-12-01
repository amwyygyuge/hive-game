import type { EnemyKind } from '../contracts';

const BOSS_KINDS: Partial<Record<EnemyKind, true>> = { worm:true, slug:true };
const PHASE_THRESHOLDS = { first:2/3, second:1/3 } as const;

export const BOSS_PHASE_EVENTS: Partial<Record<EnemyKind, string>> = { worm:'钻地沙虫', slug:'豹纹巨蛆' };

export function isBossKind(kind:EnemyKind): boolean { return BOSS_KINDS[kind] === true; }

export function bossPhase(hp:number, maxHp:number): number {
  const ratio = maxHp > 0 ? hp / maxHp : 0;
  if (ratio > PHASE_THRESHOLDS.first) return 1;
  if (ratio > PHASE_THRESHOLDS.second) return 2;
  return 3;
}

export function bossPhaseBanner(kind:EnemyKind, phase:number): string {
  const name = BOSS_PHASE_EVENTS[kind] ?? '首领';
  return `${name} · 第 ${phase} 阶段：狂暴升级`;
}
