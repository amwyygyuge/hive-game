import { performance } from 'node:perf_hooks';
import { Run } from '../src/domain/Run';
import { SpatialIndex } from '../src/domain/SpatialIndex';
import { Random, circleHit } from '../src/domain/math';
import type { InputFrame } from '../src/contracts';

const SIZE={enemies:120,queries:1000,ticks:120} as const;
const random=new Random(123),index=new SpatialIndex<{id:number;x:number;z:number;radius:number}>();
const enemies=Array.from({length:SIZE.enemies},(_,id)=>({id,x:random.between(-38,38),z:random.between(-38,38),radius:0.6}));
for(const enemy of enemies) index.upsert(enemy,{minX:enemy.x-enemy.radius,maxX:enemy.x+enemy.radius,minZ:enemy.z-enemy.radius,maxZ:enemy.z+enemy.radius});
const queries=Array.from({length:SIZE.queries},()=>{const from={x:random.between(-35,35),z:random.between(-35,35)};return {from,to:{x:from.x+3,z:from.z+2}};});
const output:typeof enemies=[];
function measure(isIndexed:boolean):{milliseconds:number;hits:number} {
  const start=performance.now();
  const hits=queries.reduce((total,query)=>{
    if(isIndexed) index.query({minX:query.from.x,maxX:query.to.x,minZ:query.from.z,maxZ:query.to.z},output);
    const candidates=isIndexed?output:enemies;
    return total+candidates.reduce((sum,enemy)=>sum+Number(circleHit({...query,center:enemy,radius:enemy.radius})<=1),0);
  },0);
  return {milliseconds:performance.now()-start,hits};
}
const brute=measure(false),indexed=measure(true);
if(brute.hits!==indexed.hits) throw new Error('Broad-phase missed a hit');
const run=new Run(123,{id:0,events:[]});run.snapshot.phase='playing';run.player.hp=run.player.maxHp=100000;
const input:InputFrame={moveX:0,moveZ:0,aim:{x:0,z:0},isFiring:false,dash:false,reload:false,interact:false,execute:false,adrenaline:false};
const start=performance.now();
for(const _ of Array.from({length:SIZE.ticks})) run.advance(1/60,input);
console.log(JSON.stringify({workload:SIZE,brute,indexed,spatial:index.getDiagnostics(),simulation:{milliseconds:performance.now()-start,enemies:run.enemies.length},navigation:run.world.navigation.getDiagnostics()},null,2));
