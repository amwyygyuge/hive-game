export const POWER_THRESHOLDS = [1, 3, 5] as const;

export interface PowerStage {
  count: number;
  name: string;
  detail: string;
}

export const POWER_STAGES: readonly PowerStage[] = [
  { count: 0, name: '电网完整', detail: '六块电池维持街区照明。' },
  { count: 1, name: '边缘断电', detail: '边缘灯光开始闪烁。' },
  { count: 3, name: '半区断电', detail: '半张街区只剩手电与枪火。' },
  { count: 5, name: '深度断电', detail: '只剩手电、枪火与目标绿光。' },
  { count: 6, name: '完全断电', detail: '最后一束光在你手里。' },
];

export function powerStage(collected: number): PowerStage {
  return POWER_STAGES.reduce((current, stage) => collected >= stage.count ? stage : current, POWER_STAGES[0]!);
}

export function isPowerThreshold(collected: number): boolean {
  return (POWER_THRESHOLDS as readonly number[]).includes(collected);
}
