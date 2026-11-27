import type { EnemyKind, GameAction, InputFrame, WeaponId } from '../contracts';

export interface ReplayTape {version:1;seed:number;scenario?:{enemy:EnemyKind;weapon:WeaponId;count:number};steps:{input:InputFrame;actions:GameAction[]}[];trailingActions:GameAction[]}
const MAX_STEPS=60*60*20;

/** Records fixed simulation steps and ordered menu actions, never render frames or wall-clock delays. */
export class ReplayRecorder {
  private tape:ReplayTape|null=null;
  private actions:GameAction[]=[];
  private playback:ReplayTape|null=null;
  private cursor=0;
  private hasFinished=false;

  start(seed:number,scenario?:ReplayTape['scenario']):void {
    this.tape={version:1,seed,scenario,steps:[],trailingActions:[]};this.actions=[];this.playback=null;this.cursor=0;this.hasFinished=false;
  }
  action(action:GameAction):void {if(this.tape&&!this.playback) this.actions.push({...action});}
  step(input:InputFrame):void {
    if(!this.tape||this.playback) return;
    if(this.tape.steps.length>=MAX_STEPS) {this.tape.trailingActions=this.actions;this.actions=[];return;}
    this.tape.steps.push({input:{...input,aim:{...input.aim}},actions:this.actions});this.actions=[];
  }
  export():ReplayTape|null {
    if(!this.tape) return null;
    return structuredClone({...this.tape,trailingActions:this.actions});
  }
  play(tape:ReplayTape):void {this.playback=structuredClone(tape);this.cursor=0;this.hasFinished=false;}
  take():{input:InputFrame;actions:GameAction[]}|null {
    if(!this.playback||this.cursor>=this.playback.steps.length) return null;
    return this.playback.steps[this.cursor++];
  }
  finish():GameAction[] {
    if(!this.playback||this.cursor<this.playback.steps.length||this.hasFinished) return [];
    this.hasFinished=true;return this.playback.trailingActions;
  }
  get isPlaying():boolean {return this.playback!==null&&!this.hasFinished;}
  get length():number {return this.tape?.steps.length??0;}
  stop():void {this.playback=null;this.tape=null;this.actions=[];}
}
