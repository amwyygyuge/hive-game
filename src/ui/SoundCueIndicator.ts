import type { GameEvent, Vec2 } from '../contracts';
import { screenEdgeAngle } from './screenEdge';

const CUE = { slots:5, life:0.55, opacity:0.42, warningOpacity:0.9 } as const;

interface Cue { node:HTMLSpanElement; life:number; lifetime:number; opacity:number }

/** Optional screen-edge markers for threat sounds so audio information has a visual fallback. */
export class SoundCueIndicator {
  private readonly cues:Cue[];
  private cursor=0;
  private isEnabled=false;

  constructor(container:HTMLElement) {
    this.cues=Array.from({length:CUE.slots},()=>{
      const node=document.createElement('span');
      node.className='sound-cue';node.hidden=true;node.setAttribute('aria-hidden','true');container.append(node);
      return {node,life:0,lifetime:CUE.life,opacity:CUE.opacity};
    });
  }

  setEnabled(isEnabled:boolean):void {
    this.isEnabled=isEnabled;
    if(isEnabled) return;
    for(const cue of this.cues) {cue.life=0;cue.node.hidden=true;}
  }

  update(player:Vec2,events:readonly GameEvent[],dt:number):void {
    if(this.isEnabled) for(const event of events) this.consume(player,event);
    for(const cue of this.cues) {
      cue.life=Math.max(0,cue.life-dt);
      cue.node.hidden=cue.life===0;
      if(cue.life>0) cue.node.style.opacity=String(cue.opacity*(cue.life/cue.lifetime));
    }
  }

  private consume(player:Vec2,event:GameEvent):void {
    if(event.type!=='enemyWarning'&&event.type!=='enemyAttack') return;
    const cue=this.cues[this.cursor++%this.cues.length];
    cue.life=cue.lifetime=CUE.life;
    cue.opacity=event.type==='enemyWarning'?CUE.warningOpacity:CUE.opacity;
    cue.node.classList.toggle('is-warning',event.type==='enemyWarning');
    cue.node.style.transform=`rotate(${screenEdgeAngle(player,event)}rad)`;
    cue.node.hidden=false;
  }

  dispose():void {for(const cue of this.cues) cue.node.remove();}
}
