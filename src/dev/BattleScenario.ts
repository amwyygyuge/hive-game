import type { EnemyKind, WeaponId } from '../contracts';
import type { Run } from '../domain/Run';

export interface BattleScenario {enemy:EnemyKind;weapon:WeaponId;count:number}

/** Development-only encounter fixture; imported exclusively behind import.meta.env.DEV. */
export function configureBattle(run:Run,scenario:BattleScenario):void {
  run.enemies.length=0;run.pickups.length=0;run.hazards.length=0;run.props.length=0;run.spatial.clear();
  run.world.blockers.length=0;run.world.syncBlockers();
  run.director.isEnabled=false;
  run.player.x=0;run.player.z=7;run.player.angle=Math.PI;run.player.ownedWeapons.push(scenario.weapon);
  run.player.weapon=scenario.weapon;run.player.reserve=999;run.player.hp=run.player.maxHp=1000;
  Object.assign(run.player.previous,{x:run.player.x,z:run.player.z,angle:run.player.angle});
  const count=Math.max(1,Math.min(50,Math.floor(scenario.count)));
  for(const index of Array.from({length:count},(_,i)=>i)) {
    const x=(index%5-2)*2.2,z: number=-Math.floor(index/5)*2;
    const enemy=run.creatures.spawn({kind:scenario.enemy,x,z});
    if(enemy) enemy.aggro=true;
  }
  run.snapshot.message='开发战斗场：固定种子、选定武器与敌人。';
}
