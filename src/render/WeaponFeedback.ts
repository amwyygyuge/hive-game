import type { GameEvent, Vec2, WeaponId } from '../contracts';
import { WEAPON_KICK } from '../domain/WeaponGeometry';

const FEEDBACK={radius:15,shakeDecay:7,maxShake:0.3,stopCooldown:0.12,killStop:0.035,executionStop:0.065,bossStop:0.05,maxStop:0.065} as const;

/** Presentation only: never pauses the session, inputs or real-time gate countdown. */
export class WeaponFeedback {
  recoil=0;
  shake=0;
  private elapsed=0;
  private stopUntil=0;
  private nextStop=0;
  private weapon:WeaponId='pistol';
  isReducedMotion=false;

  update(dt:number):void {
    this.elapsed+=dt;
    this.recoil*=Math.exp(-WEAPON_KICK[this.weapon].returnSpeed*dt);
    this.shake=Math.max(0,this.shake-FEEDBACK.shakeDecay*dt);
  }

  consume(event:GameEvent,listener:Vec2):void {
    const proximity=Math.max(0,1-Math.hypot(event.x-listener.x,event.z-listener.z)/FEEDBACK.radius);
    switch(event.type) {
      case 'shot':this.weapon=event.weapon??'pistol';this.recoil=Math.min(0.3,this.recoil+WEAPON_KICK[this.weapon].impulse);this.addShake(WEAPON_KICK[this.weapon].shake*proximity);break;
      case 'hit':this.addShake(0.025*proximity);break;
      case 'kill':this.addShake(0.07*proximity);this.stop(FEEDBACK.killStop,proximity);break;
      case 'execute':this.addShake(0.2*proximity);this.stop(FEEDBACK.executionStop,proximity);break;
      case 'explosion':this.addShake(0.3*proximity);break;
      case 'hurt':this.addShake(0.15);break;
      case 'bossPhase':this.addShake(0.18*proximity);this.stop(FEEDBACK.bossStop,proximity);break;
      default:break;
    }
  }

  private addShake(value:number):void {this.shake=this.isReducedMotion?0:Math.min(FEEDBACK.maxShake,Math.max(this.shake,value));}
  private stop(seconds:number,proximity:number):void {
    if(this.isReducedMotion||proximity<=0||this.elapsed<this.nextStop) return;
    this.stopUntil=this.elapsed+Math.min(FEEDBACK.maxStop,seconds);
    this.nextStop=this.stopUntil+FEEDBACK.stopCooldown;
  }
  get isHoldingFrame():boolean {return !this.isReducedMotion&&this.elapsed<this.stopUntil;}
  reset():void {this.recoil=0;this.shake=0;this.stopUntil=0;this.nextStop=0;}
}
