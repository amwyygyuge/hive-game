import test from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from '../src/domain/GameSession';
import { Run } from '../src/domain/Run';
import { SpatialIndex } from '../src/domain/SpatialIndex';
import { World } from '../src/domain/World';
import { EventBatch } from '../src/domain/EventBatch';
import { GameClock, SIMULATION_STEP } from '../src/app/GameClock';
import { ReplayRecorder } from '../src/app/ReplayRecorder';
import { AssetManager } from '../src/app/AssetManager';
import { Preferences } from '../src/app/Preferences';
import { WeaponFeedback } from '../src/render/WeaponFeedback';
import { interpolatePose } from '../src/render/interpolation';
import { getMuzzle } from '../src/domain/WeaponGeometry';
import { configureBattle } from '../src/dev/BattleScenario';
import type { GameEvent, HitResult, InputFrame } from '../src/contracts';
import { boxHit } from '../src/domain/math';
import { EventSounds } from '../src/audio/EventSounds';
import { GlobalEffects } from '../src/audio/AudioGraph';
import { bossMusicPressure } from '../src/audio/MusicScore';

const INPUT:InputFrame={moveX:0,moveZ:0,aim:{x:0,z:-10},isFiring:false,dash:false,reload:false,interact:false,execute:false,adrenaline:false};
function runFixture():Run {const run=new Run(123,{id:0,events:[]});run.snapshot.phase='playing';return run;}
function soundSpy():{played:string[];sounds:EventSounds} {
  const played:string[]=[];
  const sounds=new EventSounds({player:{play:options=>{played.push(options.id);},stopAll:()=>{}},effects:new GlobalEffects(),now:()=>0});
  return {played,sounds};
}

test('spatial queries deduplicate large bodies, follow moves, and remove dead entries',()=>{
  const index=new SpatialIndex<{id:number;name:string}>(),output:{id:number;name:string}[]=[];
  const enemy={id:1,name:'boss'};index.upsert(enemy,{minX:-5,maxX:5,minZ:-5,maxZ:5});
  index.queryCircle({x:0,z:0},{radius:6,output});assert.deepEqual(output,[enemy]);
  index.upsert(enemy,{minX:20,maxX:21,minZ:20,maxZ:21});index.queryCircle({x:0,z:0},{radius:6,output});assert.equal(output.length,0);
  index.remove(enemy.id);index.queryCircle({x:20,z:20},{radius:6,output});assert.equal(output.length,0);
});

test('indexed wall rays agree with direct slab tests across different rooms',()=>{
  const world=new World();
  for(const [from,to] of [[{x:0,z:28},{x:0,z:0}],[{x:0,z:20},{x:8,z:20}],[{x:-28,z:6},{x:28,z:-15}]] as const) {
    const expected=world.layout.solids.reduce((nearest:number,solid)=>Math.min(nearest,boxHit({from,to,...solid})),Infinity);
    assert.equal(world.ray(from,to).t,expected);
  }
});

test('navigation observes dynamic blockers and invalidates cached fields',()=>{
  const world=new World(),from={x:0,z:28},to={x:0,z:6};
  const door={id:1,x:0,z:20,width:world.layout.width,depth:0.8,active:false};world.blockers.push(door);world.syncBlockers();
  assert.ok(world.navigation.distance(from,{to,radius:0.4})>0);
  door.active=true;world.syncBlockers();assert.equal(world.navigation.distance(from,{to,radius:0.4}),-1);
  door.active=false;world.syncBlockers();assert.ok(world.navigation.distance(from,{to,radius:0.4})>0);
});

test('navigation clearance rejects passages too narrow for the body',()=>{
  const world=new World(),from={x:0,z:10},to={x:0,z:30};
  world.blockers.push(
    {id:1,x:-5,z:20,width:9,depth:10,active:true},
    {id:2,x:5,z:20,width:9,depth:10,active:true},
  );
  world.syncBlockers();
  assert.ok(world.navigation.distance(from,{to,radius:0.4})>0);
  assert.equal(world.navigation.distance(from,{to,radius:5}),-1);
});

test('different navigation destinations coexist in the bounded cache',()=>{
  const world=new World();
  world.navigation.distance({x:0,z:28},{to:{x:-28,z:6},radius:0.4});
  world.navigation.distance({x:0,z:28},{to:{x:28,z:6},radius:0.4});
  const first=world.navigation.getDiagnostics() as {builds:number;hits:number};
  world.navigation.distance({x:0,z:28},{to:{x:-28,z:6},radius:0.4});
  const second=world.navigation.getDiagnostics() as {builds:number;hits:number};
  assert.equal(second.builds,first.builds);assert.equal(second.hits,first.hits+1);
});

test('overlapping enemies separate without being moved through walls',()=>{
  const run=runFixture();run.enemies.length=0;run.spatial.clear();run.player.x=0;run.player.z=6;
  const first=run.creatures.spawn({kind:'bug',x:2,z:6})!,second=run.creatures.spawn({kind:'bug',x:2,z:6})!;
  first.aggro=second.aggro=true;
  for(const _ of Array.from({length:20})) run.creatures.step(SIMULATION_STEP);
  assert.ok(Math.hypot(first.x-second.x,first.z-second.z)>0.01);
  assert.equal(run.world.collision(first,first.radius),null);assert.equal(run.world.collision(second,second.radius),null);
});

test('hit result identifies actual entity, body part, critical and clamped damage',()=>{
  const source={id:0,events:[] as GameEvent[]},run=new Run(123,source);run.snapshot.phase='playing';
  const enemy=run.creatures.spawn({kind:'bug',x:3,z:28})!;
  run.combat.damage.hit({enemy,amount:100,point:{x:4,z:28},attack:{sourceId:0,shotId:99,weapon:'pistol',isCritical:true}});
  const event=source.events.find(event=>event.type==='hit')!;
  assert.equal(event.targetId,enemy.id);assert.equal(event.hit?.damage,30);assert.equal(event.hit?.isCritical,true);assert.equal(event.hit?.isLethal,true);
});

test('shotgun hit batching keeps separate targets and combines pellets of one shot',()=>{
  const batch=new EventBatch();
  const hit:HitResult={sourceId:0,shotId:8,targetId:2,weapon:'shotgun',part:'body',isCritical:false,isArmored:false,isLethal:false,damage:9};
  batch.push({type:'hit',x:0,z:0,value:9,hit});batch.push({type:'hit',x:0,z:0,value:9,hit:{...hit,isCritical:true,isLethal:true}});
  batch.push({type:'hit',x:1,z:0,value:9,hit:{...hit,targetId:3}});
  const events=batch.drain();assert.equal(events.length,2);assert.equal(events[0].value,18);assert.equal(events[0].hit?.isLethal,true);assert.equal(events[1].hit?.targetId,3);
});

test('player shot event and projectile share the authoritative muzzle and shot ID',()=>{
  const source={id:0,events:[] as GameEvent[]},run=new Run(123,source);run.snapshot.phase='playing';
  run.player.angle=Math.PI;run.combat.shoot();
  const shot=source.events.find(event=>event.type==='shot')!,muzzle=getMuzzle(run.player,run.player.weapon);
  assert.equal(shot.x,muzzle.x);assert.equal(shot.z,muzzle.z);assert.equal(run.projectiles[0].shotId,shot.shotId);assert.equal(run.projectiles[0].x,muzzle.x);
});

test('gun muzzle cannot project a bullet through a nearby wall',()=>{
  const run=runFixture();run.enemies.length=0;run.spatial.clear();run.player.x=0;run.player.z=82.5;run.player.angle=0;run.player.weapon='rocket';
  run.combat.shoot();assert.equal(run.projectiles.length,0);
});

test('worm warning and emergence are different events; warning is not replayed on emergence',()=>{
  const source={id:0,events:[] as GameEvent[]},run=new Run(123,source);run.snapshot.phase='playing';run.enemies.length=0;run.spatial.clear();
  run.player.x=0;run.player.z=6;run.player.hp=1000;
  const worm=run.creatures.spawn({kind:'worm',x:4,z:6})!;
  run.creatures.step(5.1);assert.equal(worm.state,'warning');assert.equal(source.events.filter(event=>event.type==='enemyWarning').length,1);
  source.events.length=0;run.creatures.step(2.1);
  assert.equal(source.events.filter(event=>event.type==='enemyWarning').length,0);assert.ok(source.events.some(event=>event.type==='enemyAttack'&&event.state==='exposed'));
});

test('worm contact attacks do not replay the emergence explosion or underground warning',()=>{
  const {played,sounds}=soundSpy();
  const snapshot=new GameSession().getSnapshot();
  sounds.consume(snapshot,[
    {type:'enemyWarning',kind:'worm',state:'warning',x:0,z:0},
    {type:'enemyAttack',kind:'worm',state:'exposed',x:0,z:0},
    {type:'enemyAttack',kind:'worm',state:'exposed',targetId:0,x:0,z:0},
  ]);
  sounds.consume(snapshot,[{type:'enemyAttack',kind:'worm',state:'exposed',targetId:0,x:0,z:0}]);
  assert.deepEqual(played,['alert.worm','warning','explosion']);
});

test('ordinary aggro cues and attack warnings use distinct sounds',()=>{
  const {played,sounds}=soundSpy();
  const snapshot=new GameSession().getSnapshot();
  sounds.consume(snapshot,[
    {type:'enemyCue',kind:'bug',x:0,z:0},
    {type:'enemyWarning',kind:'bug',state:'leapWarning',x:0,z:0},
  ]);
  assert.deepEqual(played,['cue.bug','alert.bug','warning']);
});

test('frame clock freezes paused time and does not catch up background duration',()=>{
  const clock=new GameClock(),session=new GameSession(1);session.dispatch({type:'start'});
  clock.begin(0,true);assert.equal(clock.begin(1000/60,true),1);
  assert.equal(clock.begin(5000,false),0);assert.equal(clock.frame({...session.getSnapshot(),phase:'paused'}).worldDelta,0);
  clock.reset();assert.equal(clock.begin(10000,true),0);assert.ok(clock.begin(10100,true)<=6);
});

test('interpolation takes the shortest angular arc and never changes simulation poses',()=>{
  const current={x:10,z:4,angle:-Math.PI+0.1,previous:{x:0,z:0,angle:Math.PI-0.1}},output={x:0,z:0,angle:0};
  interpolatePose(current,{alpha:0.5,output});assert.equal(output.x,5);assert.equal(output.z,2);assert.ok(Math.abs(output.angle-Math.PI)<1e-8);assert.equal(current.x,10);
});

test('slow-motion simulation and frame clocks slow enemies and preserve gate real time',()=>{
  const run=runFixture();run.player.adrenaline=1;run.snapshot.gatePhase='opening';run.snapshot.gateRemaining=30;
  run.advance(SIMULATION_STEP,{...INPUT,adrenaline:true});
  assert.equal(run.snapshot.time.worldScale,0.35);assert.ok(Math.abs(run.snapshot.time.worldElapsed-SIMULATION_STEP*0.35)<1e-9);
  assert.ok(Math.abs(run.snapshot.gateRemaining-(30-SIMULATION_STEP))<1e-9);
});

test('kill hit-stop is bounded under continuous events and distant blasts do not shake camera',()=>{
  const feedback=new WeaponFeedback(),listener={x:0,z:0},holds: boolean[]=[];
  for(const _ of Array.from({length:60})) {feedback.update(SIMULATION_STEP);feedback.consume({type:'kill',x:0,z:0},listener);holds.push(feedback.isHoldingFrame);}
  assert.ok(holds.filter(Boolean).length<30);assert.ok(holds.some(value=>!value));
  feedback.reset();feedback.consume({type:'explosion',x:100,z:100},listener);assert.equal(feedback.shake,0);
  feedback.isReducedMotion=true;feedback.consume({type:'execute',x:0,z:0},listener);assert.equal(feedback.isHoldingFrame,false);
});

test('fixed seed tape reproduces simulation including menu actions and projectile outcomes',()=>{
  const scenario={enemy:'bug',weapon:'smg',count:3} as const;
  const configure=(run:Run):void=>configureBattle(run,scenario);
  const original=new GameSession(123,{configure}),replayed=new GameSession(123,{configure}),recorder=new ReplayRecorder();
  original.dispatch({type:'start'});replayed.dispatch({type:'start'});recorder.start(123,scenario);
  for(const index of Array.from({length:100},(_,i)=>i)) {
    const input={...INPUT,isFiring:index%3===0,moveX:index<20?1:0};
    if(index===30) {const action={type:'equip',id:'pistol'} as const;original.dispatch(action);recorder.action(action);}
    recorder.step(input);original.step(SIMULATION_STEP,input);
  }
  const tape=recorder.export()!;recorder.play(tape);
  for(const _ of tape.steps) {
    const entry=recorder.take()!;for(const action of entry.actions) replayed.dispatch(action);replayed.step(SIMULATION_STEP,entry.input);
  }
  assert.deepEqual(replayed.getSnapshot(),original.getSnapshot());
  assert.deepEqual(replayed.drainEvents(),original.drainEvents());
});

test('resource cache shares inflight loads, retries failed loads and releases once',async()=>{
  const stats={loads:0,releases:0};
  const manager=new AssetManager<{key:string}>({load:async key=>{stats.loads++;if(stats.loads===1) throw new Error('offline');return {key};},release:()=>stats.releases++});
  await assert.rejects(manager.load('model'),/offline/);
  const [a,b]=await Promise.all([manager.load('model'),manager.load('model')]);assert.equal(a,b);assert.equal(stats.loads,2);
  manager.dispose();manager.dispose();assert.equal(stats.releases,1);await assert.rejects(manager.load('model'));
});

test('resource completing after cancellation is released, not resurrected',async()=>{
  const state={released:0};
  const manager=new AssetManager<{id:number}>({load:async()=>{await Promise.resolve();return {id:1};},release:()=>state.released++});
  const promise=manager.load('late');manager.dispose();
  await assert.rejects(promise);assert.equal(state.released,1);
});

test('preferences persist and reject reserved or duplicate key bindings',()=>{
  const memory={text:null as string|null},storage={getItem:()=>memory.text,setItem:(_key:string,text:string)=>{memory.text=text;}};
  const preferences=new Preferences(storage);assert.equal(preferences.setBinding('up','KeyZ'),true);assert.equal(preferences.setBinding('down','KeyZ'),false);assert.equal(preferences.setBinding('up','Escape'),false);
  preferences.value.quality='low';preferences.value.audio.music=0.2;preferences.value.reducedMotion=true;preferences.value.showSoundCues=true;preferences.save();
  const restored=new Preferences(storage);assert.equal(restored.value.keys.up,'KeyZ');assert.equal(restored.value.quality,'low');assert.equal(restored.value.audio.music,0.2);assert.equal(restored.value.reducedMotion,true);assert.equal(restored.value.showSoundCues,true);
});

test('malformed saved preferences do not break initialization',()=>{
  const storage={getItem:()=>'{broken',setItem:()=>undefined};const preferences=new Preferences(storage);
  assert.equal(preferences.value.keys.up,'KeyW');assert.ok(preferences.error.length>0);
});

test('published hit results cannot change when their source projectile moves',()=>{
  const source={id:0,events:[] as GameEvent[]},run=new Run(123,source);run.snapshot.phase='playing';
  run.combat.shoot();const projectile=run.projectiles[0],enemy=run.creatures.spawn({kind:'bug',x:3,z:28})!;
  run.combat.damage.hit({enemy,amount:5,point:run.player,attack:projectile});
  const event=source.events.find(event=>event.type==='hit')!,captured=JSON.stringify(event);
  projectile.previous.x=999;projectile.damage=0;projectile.x=999;
  assert.equal(JSON.stringify(event),captured);assert.equal(event.hit?.damage,5);
});

test('level-up event plays a dedicated confirmation sound',()=>{
  const {played,sounds}=soundSpy();
  sounds.consume(new GameSession().getSnapshot(),[{type:'levelUp',x:0,z:0,value:2}]);
  assert.deepEqual(played,['levelUp']);
});

test('boss music pressure rises with health phase',()=>{
  const run=runFixture();run.enemies.length=0;run.spatial.clear();run.player.x=0;run.player.z=6;
  const boss=run.creatures.spawn({kind:'worm',x:4,z:6})!;
  boss.hp=boss.maxHp;assert.deepEqual(bossMusicPressure(run.snapshot,'worm'),{});
  boss.hp=Math.floor(boss.maxHp*0.5);const phase2=bossMusicPressure(run.snapshot,'worm');
  assert.ok((phase2.rhythm??0)>0);assert.equal(phase2.frenzy,undefined);
  boss.hp=Math.floor(boss.maxHp*0.2);assert.ok((bossMusicPressure(run.snapshot,'worm').frenzy??0)>0);
});

test('combo break uses the low combo cue',()=>{
  const {played,sounds}=soundSpy();
  sounds.consume(new GameSession().getSnapshot(),[{type:'comboBreak',x:0,z:0,value:6}]);
  assert.deepEqual(played,['combo']);
});

test('elite gate waves use the queen alert without spamming normal waves',()=>{
  const {played,sounds}=soundSpy();const snapshot=new GameSession().getSnapshot();
  sounds.consume(snapshot,[{type:'gateWave',x:0,z:0,value:0,isElite:false}]);
  assert.deepEqual(played,[]);
  sounds.consume(snapshot,[{type:'gateWave',x:0,z:0,value:1,isElite:true}]);
  assert.deepEqual(played,['alert.queen']);
});
