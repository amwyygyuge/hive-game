const SAMPLE_COUNT=180;
const STAGES=['simulation','render','audio','frame'] as const;
type Stage=typeof STAGES[number];

export class PerformanceMonitor {
  private readonly samples:Record<Stage,Float64Array>=Object.fromEntries(STAGES.map(stage=>[stage,new Float64Array(SAMPLE_COUNT)])) as Record<Stage,Float64Array>;
  private cursor=0;
  private count=0;
  record(sample:Record<Stage,number>):void {
    for(const stage of STAGES) this.samples[stage][this.cursor]=sample[stage];
    this.cursor=(this.cursor+1)%SAMPLE_COUNT;this.count=Math.min(SAMPLE_COUNT,this.count+1);
  }
  getDiagnostics():object {
    return Object.fromEntries(STAGES.map(stage=>{
      const values=Array.from(this.samples[stage].subarray(0,this.count)).sort((a,b)=>a-b);
      const mean=values.reduce((sum,value)=>sum+value,0)/Math.max(1,values.length);
      return [stage,{meanMs:mean,p95Ms:values[Math.floor((values.length-1)*0.95)]??0,maxMs:values[values.length-1]??0,samples:this.count}];
    }));
  }
}
