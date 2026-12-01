import type { PlayerView, UpgradeId } from '../contracts';
import { RULES, WEAPONS } from './config';

const PERCENT=100;
const PREVIEW = {
  damage:0.1, fireRate:0.08, reload:0.15, speed:0.05, dash:0.15,
  critical:0.06, pickup:0.3, regeneration:0.5, flashlight:0.2, quiet:0.7,
  economy:0.1, health:20, flashlightBase:12,
} as const;

function format(value:number):string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** Human-readable current -> next values for the upgrade card, using the same formulas as gameplay. */
export function upgradePreview(id:UpgradeId,player:PlayerView):string {
  const stack=player.stacks[id];
  const weapon=WEAPONS[player.weapon];
  switch (id) {
    case 'damage': {
      const current=weapon.damage*weapon.pellets*(1+PREVIEW.damage*stack)*(player.silenced?0.9:1);
      const next=weapon.damage*weapon.pellets*(1+PREVIEW.damage*(stack+1))*(player.silenced?0.9:1);
      return `每发伤害 ${format(current)} → ${format(next)}`;
    }
    case 'fireRate': return `射速 ${format(weapon.rate*(1+PREVIEW.fireRate*stack))}/s → ${format(weapon.rate*(1+PREVIEW.fireRate*(stack+1)))}/s`;
    case 'reload': return `换弹 ${format(weapon.reload/(1+PREVIEW.reload*stack))}s → ${format(weapon.reload/(1+PREVIEW.reload*(stack+1)))}s`;
    case 'speed': return `移速 ${format(RULES.playerSpeed*(1+PREVIEW.speed*stack))} → ${format(RULES.playerSpeed*(1+PREVIEW.speed*(stack+1)))}`;
    case 'dash': return `冲刺冷却 ${format(RULES.dashCooldown*(1-PREVIEW.dash*stack))}s → ${format(RULES.dashCooldown*(1-PREVIEW.dash*(stack+1)))}s`;
    case 'health': return `生命上限 ${format(player.maxHp)} → ${format(player.maxHp+PREVIEW.health)}`;
    case 'critical': return `暴击率 ${format(PREVIEW.critical*stack*PERCENT)}% → ${format(PREVIEW.critical*(stack+1)*PERCENT)}%`;
    case 'pickup': return `拾取半径 ${format(RULES.pickupRadius*(1+PREVIEW.pickup*stack))} → ${format(RULES.pickupRadius*(1+PREVIEW.pickup*(stack+1)))}`;
    case 'regeneration': return `每秒回复 ${format(PREVIEW.regeneration*stack)} → ${format(PREVIEW.regeneration*(stack+1))}`;
    case 'flashlight': return `手电范围 ${format(PREVIEW.flashlightBase*(1+PREVIEW.flashlight*stack))} → ${format(PREVIEW.flashlightBase*(1+PREVIEW.flashlight*(stack+1)))}`;
    case 'quiet': return `脚步半径 ${format(PREVIEW.quiet**stack*PERCENT)}% → ${format(PREVIEW.quiet**(stack+1)*PERCENT)}%`;
    case 'greed': return `金币掉落 +${format(PREVIEW.economy*stack*PERCENT)}% → +${format(PREVIEW.economy*(stack+1)*PERCENT)}%`;
    case 'learning': return `经验获取 +${format(PREVIEW.economy*stack*PERCENT)}% → +${format(PREVIEW.economy*(stack+1)*PERCENT)}%`;
    case 'trialWeapon': return `限时 ${RULES.trialWeaponDuration} 秒`;
    case 'nightVision': return stack===0 ? '解锁暗处轮廓' : '已经解锁';
    case 'heartbeat': return stack===0 ? '解锁 20m Boss 心跳' : '已经解锁';
  }
}
