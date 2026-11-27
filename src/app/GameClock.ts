import type { FrameTiming, GameSnapshot } from '../contracts';

export const SIMULATION_STEP=1/60;
const CLOCK={seconds:1000,maxDelta:0.1,maxSteps:6} as const;

export class GameClock {
  private last:number|null=null;
  private accumulator=0;
  private readonly timing:FrameTiming={realDelta:0,playerDelta:0,worldDelta:0,alpha:1,isPaused:true};
  droppedSeconds=0;

  begin(now:number,isPlaying:boolean):number {
    const elapsed=this.last===null?0:Math.max(0,(now-this.last)/CLOCK.seconds);this.last=now;
    const dt=Math.min(CLOCK.maxDelta,elapsed);this.droppedSeconds+=Math.max(0,elapsed-dt);
    this.timing.realDelta=dt;
    if(!isPlaying) {this.accumulator=0;return 0;}
    this.accumulator+=dt;
    const steps=Math.min(CLOCK.maxSteps,Math.floor((this.accumulator+Number.EPSILON)/SIMULATION_STEP));
    this.accumulator-=steps*SIMULATION_STEP;
    return steps;
  }

  frame(snapshot:GameSnapshot):FrameTiming {
    const isPlaying=snapshot.phase==='playing';this.timing.isPaused=!isPlaying;
    this.timing.alpha=isPlaying?Math.min(1,this.accumulator/SIMULATION_STEP):1;
    this.timing.playerDelta=isPlaying?this.timing.realDelta:0;
    this.timing.worldDelta=this.timing.playerDelta*snapshot.time.worldScale;
    return this.timing;
  }

  reset():void {this.last=null;this.accumulator=0;this.timing.alpha=1;}
}
