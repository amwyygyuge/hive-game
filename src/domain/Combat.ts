import type { PropView, Vec2 } from '../contracts';
import { RULES, WEAPONS } from './config';
import { circleHit, distance, retain } from './math';
import { Enemy, type Projectile } from './entities';
import type { Run } from './Run';
import { Damage } from './Damage';
import { getMuzzle, PLAYER_ID } from './WeaponGeometry';
export class Combat {
  readonly damage:Damage;
  private readonly candidates:Enemy[]=[];
  constructor(private readonly run:Run) { this.damage=new Damage(run); }
  shoot():void {
    const p=this.run.player,w=WEAPONS[p.weapon],muzzle=getMuzzle(p,p.weapon),shotId=this.run.nextId();
    const firingAngle=p.angle;
    this.run.emit({type:'shot',x:muzzle.x,z:muzzle.z,angle:firingAngle,weapon:p.weapon,silenced:p.silenced,value:w.noise*(p.silenced?0.2:1),sourceId:PLAYER_ID,shotId});
    for(const index of Array.from({length:w.pellets},(_,i)=>i)) {
      const spread=(w.pellets>1?0.26:0)*(index-(w.pellets-1)/2)/Math.max(1,w.pellets-1);
      const isCritical=this.critical();
      const bullet:Projectile={id:this.run.nextId(),sourceId:PLAYER_ID,shotId,isCritical,x:p.x,z:p.z,previous:{x:p.x,z:p.z},angle:firingAngle+spread,radius:RULES.projectileRadius,isEnemy:false,isRocket:p.weapon==='rocket',life:RULES.shotLife,damage:w.damage*(1+0.1*p.stacks.damage)*(isCritical?2:1)*(p.silenced?0.9:1),speed:p.weapon==='rocket'?RULES.rocketSpeed:RULES.bulletSpeed,weapon:p.weapon};
      this.resolveSegment(bullet,muzzle);
      if(bullet.life>0) this.run.projectiles.push(bullet);
    }
  }
  private critical():boolean { return this.run.random.next()<0.06*this.run.player.stacks.critical; }
  enemyShot(args:{from:Vec2;angle:number;damage:number;speed?:number;sourceId?:number}):void {
    this.run.projectiles.push({id:this.run.nextId(),sourceId:args.sourceId??-1,shotId:this.run.nextId(),isCritical:false,x:args.from.x,z:args.from.z,previous:{...args.from},angle:args.angle,radius:RULES.projectileRadius,isEnemy:true,isRocket:false,life:1.4,damage:args.damage,speed:args.speed??RULES.stingerSpeed,weapon:'pistol'});
  }
  step(dt:number):void {
    this.run.refreshSpatial();
    for(const bullet of this.run.projectiles) this.advance(bullet,dt);
    retain(this.run.projectiles,bullet=>bullet.life>0);
  }
  private advance(bullet:Projectile,dt:number):void {
    bullet.life-=dt;bullet.previous.x=bullet.x;bullet.previous.z=bullet.z;
    this.resolveSegment(bullet,{x:bullet.x+Math.sin(bullet.angle)*bullet.speed*dt,z:bullet.z+Math.cos(bullet.angle)*bullet.speed*dt});
  }
  private resolveSegment(bullet:Projectile,to:Vec2):void {
    const hit=this.sweep(bullet,to);
    if(hit.t>=1) { bullet.x=to.x;bullet.z=to.z;return; }
    bullet.x=bullet.previous.x+(to.x-bullet.previous.x)*hit.t;bullet.z=bullet.previous.z+(to.z-bullet.previous.z)*hit.t;
    bullet.life=0;
    if(bullet.isRocket) { this.run.environment.explode({x:bullet.x,z:bullet.z,radius:RULES.rocketRadius,enemy:bullet.damage,player:bullet.damage/2,attack:bullet});return; }
    if(hit.enemy) { this.damage.hit({enemy:hit.enemy,amount:bullet.damage,point:{x:bullet.x,z:bullet.z},attack:bullet});return; }
    if(hit.prop) { this.run.environment.hitProp(hit.prop,bullet.damage);return; }
    if(hit.player) this.damage.hurtPlayer({amount:bullet.damage,from:bullet.previous,damageType:'projectile',sourceId:bullet.sourceId});
  }
  private sweep(bullet:Projectile,to:Vec2):{t:number;enemy?:Enemy;player?:boolean;prop?:PropView} {
    const ray=this.run.world.ray(bullet,to);
    const best={t:ray.t,enemy:undefined as Enemy|undefined,player:false,prop:this.run.props.find(prop=>prop.id===ray.id)};
    for(const prop of this.run.props) {
      if(prop.hp<=0||prop.kind==='door') continue;
      const t=circleHit({from:bullet,to,center:prop,radius:0.55});
      if(t<best.t) {best.t=t;best.prop=prop;}
    }
    if(!bullet.isEnemy) {
      this.run.spatial.query({minX:Math.min(bullet.x,to.x),maxX:Math.max(bullet.x,to.x),minZ:Math.min(bullet.z,to.z),maxZ:Math.max(bullet.z,to.z)},this.candidates);
      for(const enemy of this.candidates) {
        if(enemy.isDead||!enemy.isVulnerable) continue;
        const t=circleHit({from:bullet,to,center:enemy,radius:enemy.radius});
        if(t<best.t) { best.t=t;best.enemy=enemy;best.prop=undefined; }
      }
    } else {
      const t=circleHit({from:bullet,to,center:this.run.player,radius:RULES.playerRadius});
      if(t<best.t) { best.t=t;best.player=true;best.prop=undefined; }
    }
    return best;
  }
  executableTarget():Enemy|undefined {
    const p=this.run.player;
    return this.run.enemies.find(e=>!e.isDead&&e.isVulnerable&&e.isExecutable&&distance(e,p)<=RULES.executionRange+e.radius&&this.run.world.visible(p,e));
  }
  execute():void {
    const p=this.run.player;
    const target=this.executableTarget();
    if(!target) return;
    this.damage.kill(target,{silent:true});
    p.hp=Math.min(p.maxHp,p.hp+RULES.executionHeal);p.invulnerable=Math.max(p.invulnerable,RULES.executionInvulnerability);
    const weapon=WEAPONS[p.weapon];p.ammo=Math.min(weapon.magazine,p.ammo+Math.ceil(weapon.magazine*RULES.magazineRecovery));
    this.run.emit({type:'execute',x:target.x,z:target.z,kind:target.kind,sourceId:PLAYER_ID,targetId:target.id});
  }
}
