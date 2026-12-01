import type { RunStatsView } from '../contracts';

export class RunStats implements RunStatsView {
  private readonly hitShots = new Set<number>();
  shotsFired = 0;
  shotsHit = 0;
  damageDealt = 0;
  damageTaken = 0;
  maxCombo = 0;
  lastCause = '未知';

  recordShot(): void { this.shotsFired++; }

  recordHit(shotId:number, damage:number): void {
    if (!this.hitShots.has(shotId)) {
      this.hitShots.add(shotId);
      this.shotsHit++;
    }
    this.damageDealt += damage;
  }

  recordDamage(amount: number, cause: string): void {
    this.damageTaken += amount;
    if (amount > 0) this.lastCause = cause;
  }

  recordCombo(combo: number): void {
    if (combo > this.maxCombo) this.maxCombo = combo;
  }
}
