import type { GameEvent, HitResult } from '../contracts';

/** One impact per shot/target per presentation batch, including all shotgun pellets. */
export class EventBatch {
  private pending:GameEvent[]=[];
  private readonly hits=new Map<string,number>();

  push(event:GameEvent):void {
    if(event.type!=='hit'||!event.hit) {this.pending.push(event);return;}
    const key=`${event.hit.shotId}:${event.hit.targetId}`,index=this.hits.get(key);
    if(index===undefined) {this.hits.set(key,this.pending.length);this.pending.push(event);return;}
    const previous=this.pending[index],old=previous.hit!;
    const hit:HitResult={...old,damage:old.damage+event.hit.damage,isCritical:old.isCritical||event.hit.isCritical,isArmored:old.isArmored&&event.hit.isArmored,isLethal:old.isLethal||event.hit.isLethal};
    this.pending[index]={...previous,value:hit.damage,hit};
  }

  drain():GameEvent[] {const batch=this.pending;this.pending=[];this.hits.clear();return batch;}
  clear():void {this.pending.length=0;this.hits.clear();}
}
