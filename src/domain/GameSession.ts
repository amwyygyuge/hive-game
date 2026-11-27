import type { GameAction, GameEvent, GameSnapshot, InputFrame } from '../contracts';
import { RULES } from './config';
import { Run } from './Run';
import { EventBatch } from './EventBatch';
export class GameSession {
  private readonly source={id:0,events:[] as GameEvent[]};
  private readonly batch=new EventBatch();
  private run:Run;
  private generation=0;
  constructor(private seed=Math.floor(Math.random()*0xFFFFFFFF),private readonly options:{configure?:(run:Run)=>void}={}) {
    this.run=new Run(seed,this.source);this.options.configure?.(this.run);this.run.snapshot.runId=++this.generation;
  }
  getSnapshot():GameSnapshot {return this.run.snapshot;}

  reset(options:{seed?:number;configure?:(run:Run)=>void}={}):void {
    this.seed=options.seed??this.seed;this.source.id=0;this.source.events.length=0;this.batch.clear();
    this.run=new Run(this.seed,this.source);this.run.snapshot.runId=++this.generation;
    (options.configure??this.options.configure)?.(this.run);
  }

  step(dtSeconds:number,input:InputFrame):void {
    if(!Number.isFinite(dtSeconds)||dtSeconds<=0||this.run.snapshot.phase!=='playing') return;
    const cursor={remaining:Math.min(RULES.maxFrame,dtSeconds),first:true};
    const held={...input,dash:false,reload:false,interact:false,execute:false,adrenaline:false};
    while(cursor.remaining>1e-8&&this.run.snapshot.phase==='playing') {
      const dt=Math.min(cursor.remaining,RULES.maxStep);
      this.run.advance(dt,cursor.first?input:held);cursor.first=false;cursor.remaining-=dt;
    }
  }

  dispatch(action:GameAction):void {
    const state=this.run.snapshot;
    switch(action.type) {
      case 'restart':this.reset();break;
      case 'start':if(state.phase==='ready') state.phase='playing';break;
      case 'pause':if(state.phase==='playing') state.phase='paused';break;
      case 'resume':if(state.phase==='paused') state.phase='playing';break;
      case 'closeShop':state.isShopOpen=false;this.run.shopDismissed=true;break;
      case 'upgrade':this.run.choose(action.id);break;
      case 'buy':this.run.controller.buy(action.id);break;
      case 'equip':this.run.controller.equip(action.id);break;
    }
  }
  drainEvents():GameEvent[] {
    for(const event of this.source.events) this.batch.push(event);
    this.source.events.length=0;return this.batch.drain();
  }
  getDiagnostics():object {return {tick:this.run.snapshot.time.tick,spatial:this.run.spatial.getDiagnostics(),navigation:this.run.world.navigation.getDiagnostics()};}
  getNavigationPaths():{id:number;points:{x:number;z:number}[]}[] {
    const nearby=this.run.enemies.filter(enemy=>!enemy.isDead&&Math.hypot(enemy.x-this.run.player.x,enemy.z-this.run.player.z)<20).slice(0,8);
    return nearby.map(enemy=>({id:enemy.id,points:this.run.world.navigation.trace(enemy,{to:enemy.kind==='ghoul'?enemy.target:this.run.player,radius:enemy.radius})}));
  }
}
