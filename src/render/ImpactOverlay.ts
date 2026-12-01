import { Camera, Vector3 } from 'three';
import type { GameEvent, HitPart } from '../contracts';

const FEEDBACK={capacity:28,lifetime:0.65,rise:48} as const;
const PART_LABELS:Partial<Record<HitPart,string>>={segment:'体节',leg:'肢体',abdomen:'腹部',horn:'角',wing:'翼',arm:'螯肢'};
interface Label {node:HTMLSpanElement;life:number;x:number;z:number;height:number;key:string;damage:number;isArmored:boolean;isCritical:boolean;isLethal:boolean}

export class ImpactOverlay {
  private readonly labels:Label[];
  private readonly vector=new Vector3();
  private readonly marker=document.createElement('span');
  private cursor=0;
  private markerLife=0;
  private readonly pointer={x:0,y:0};
  private readonly lifecycle=new AbortController();
  constructor(private readonly container:HTMLElement) {
    this.labels=Array.from({length:FEEDBACK.capacity},()=>{
      const node=document.createElement('span');node.className='world-impact';node.setAttribute('aria-hidden','true');node.hidden=true;container.append(node);
      return {node,life:0,x:0,z:0,height:1.4,key:'',damage:0,isArmored:false,isCritical:false,isLethal:false};
    });
    this.marker.className='hit-marker';this.marker.hidden=true;this.marker.setAttribute('aria-hidden','true');container.append(this.marker);
    window.addEventListener('pointermove',event=>{this.pointer.x=event.clientX;this.pointer.y=event.clientY;},{signal:this.lifecycle.signal});
  }

  update(camera:Camera,args:{dt:number;events:readonly GameEvent[]}):void {
    for(const event of args.events) this.consume(event);
    this.markerLife=Math.max(0,this.markerLife-args.dt);this.marker.hidden=this.markerLife===0;
    this.marker.style.transform=`translate(${this.pointer.x}px,${this.pointer.y}px)`;
    for(const label of this.labels) {
      label.life=Math.max(0,label.life-args.dt);label.node.hidden=label.life===0;
      if(label.life===0) continue;
      this.vector.set(label.x,label.height,label.z).project(camera);
      const x=(this.vector.x+1)*this.container.clientWidth/2;
      const y=(1-this.vector.y)*this.container.clientHeight/2-(1-label.life/FEEDBACK.lifetime)*FEEDBACK.rise;
      label.node.style.transform=`translate(${x}px,${y}px)`;label.node.style.opacity=String(Math.min(1,label.life*4));
    }
  }

  private consume(event:GameEvent):void {
    if(event.type==='pickup'&&(event.value??0)>0) {this.showText(event,`+${event.value} G`,'pickup');return;}
    if(event.type==='xp'&&(event.value??0)>0) {this.showText(event,`+${Math.round(event.value!)} XP`,'xp');return;}
    if(event.type==='sever') {const part=event.part?PART_LABELS[event.part]:undefined;this.showText(event,part?`断肢 · ${part}`:'断肢','sever');return;}
    if(event.type==='comboBreak') {this.showText(event,`连杀中断 · ${event.value??0}`,'combo');return;}
    if(event.type!=='hit'&&event.type!=='execute') return;
    const key=`${event.shotId}:${event.targetId}`;
    const existing=event.hit?this.labels.find(label=>label.life>0&&label.key===key):undefined;
    const label=existing??this.labels[this.cursor++%FEEDBACK.capacity];
    label.key=key;label.x=event.x;label.z=event.z;label.height=1.4;label.life=FEEDBACK.lifetime;
    label.damage=(existing?label.damage:0)+(event.hit?.damage??event.value??0);
    label.isCritical=Boolean(event.hit?.isCritical)||(Boolean(existing)&&label.isCritical);
    label.isArmored=Boolean(event.hit?.isArmored)&&(!existing||label.isArmored);
    label.isLethal=Boolean(event.hit?.isLethal)||(Boolean(existing)&&label.isLethal);
    const prefix=label.isArmored?'护甲 ':label.isCritical?'暴击 ':'';
    label.node.textContent=event.type==='execute'?'处决 +8 HP':`${prefix}${Math.round(label.damage)}${label.isLethal?' 击杀':''}`;
    label.node.classList.toggle('execution',event.type==='execute');label.node.classList.toggle('armored',label.isArmored);
    label.node.classList.toggle('critical',label.isCritical);label.node.classList.toggle('lethal',label.isLethal);
    label.node.classList.remove('pickup','xp','sever','combo');
    this.markerLife=0.15;this.marker.textContent=label.isArmored?'◇':'×';
    this.marker.dataset.kind=label.isLethal?'kill':label.isCritical?'critical':label.isArmored?'armor':'normal';
  }

  private showText(event:GameEvent,text:string,className:'pickup'|'xp'|'sever'|'combo'):void {
    const label=this.labels[this.cursor++%FEEDBACK.capacity];
    label.key='';label.x=event.x;label.z=event.z;label.height=0.95;label.life=FEEDBACK.lifetime;
    label.damage=0;label.isArmored=false;label.isCritical=false;label.isLethal=false;
    label.node.textContent=text;
    for(const name of ['execution','armored','critical','lethal','pickup','xp','sever','combo']) label.node.classList.toggle(name,name===className);
  }

  reset():void {for(const label of this.labels) {label.life=0;label.node.hidden=true;}this.markerLife=0;this.marker.hidden=true;}
  dispose():void {this.lifecycle.abort();this.marker.remove();for(const label of this.labels) label.node.remove();}
}
