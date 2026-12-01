import type { BatteryView, GameEvent, GameState, HazardView, PickupView, PropView, UpgradeId, Vec2 } from '../contracts';
import { Random } from './math';
import { World } from './World';
import { Enemy, Player, type Projectile } from './entities';
import { Combat } from './Combat';
import { Enemies } from './Enemies';
import { Environment } from './Environment';
import { Progression } from './Progression';
import { Objectives } from './Objectives';
import { Director } from './Director';
import { PlayerController } from './PlayerController';
import type { InputFrame } from '../contracts';
import { RULES } from './config';
import { SpatialIndex } from './SpatialIndex';
import { RunStats } from './RunStats';
export class Run {
  readonly random:Random; readonly world=new World(); readonly player=new Player();
  readonly enemies:Enemy[]=[]; readonly projectiles:Projectile[]=[];readonly pickups:PickupView[]=[];
  readonly batteries:BatteryView[]=[];readonly hazards:HazardView[]=[];readonly props:PropView[]=[];
  readonly snapshot:GameState;
  readonly stats=new RunStats();
  readonly spatial=new SpatialIndex<Enemy>();
  readonly activeEnemies:Enemy[]=[];
  readonly combat:Combat;readonly creatures:Enemies;readonly environment:Environment;
  readonly progression:Progression;readonly objectives:Objectives;readonly director:Director;readonly controller:PlayerController;
  messageTime=0; gunHeat=0; readonly lastGun:Vec2={x:0,z:28}; shopDismissed=false;
  constructor(readonly seed:number,private readonly source:{id:number;events:GameEvent[]}) {
    this.random=new Random(seed);
    const spawn=this.world.layout.spawn;
    this.player.x=spawn.x;this.player.z=spawn.z;
    this.player.previous.x=spawn.x;this.player.previous.z=spawn.z;
    this.lastGun.x=spawn.x;this.lastGun.z=spawn.z;
    this.snapshot={phase:'ready',elapsed:0,seed,runId:0,time:{tick:0,worldElapsed:0,worldScale:1,playerDelta:0,worldDelta:0},player:this.player,enemies:this.enemies,projectiles:this.projectiles,pickups:this.pickups,batteries:this.batteries,hazards:this.hazards,props:this.props,batteriesCollected:0,gatePhase:'locked',gateRemaining:0,upgradeOptions:[],isShopOpen:false,message:'集齐六块电池，返回南部大门。',regionName:this.world.region(spawn).name,world:this.world.layout,interaction:null};
    this.snapshot.runId=this.nextId();
    this.snapshot.interaction=null;
    this.snapshot.stats=this.stats;
    this.combat=new Combat(this);this.creatures=new Enemies(this);this.environment=new Environment(this);
    this.progression=new Progression(this);this.objectives=new Objectives(this);this.director=new Director(this);
    this.controller=new PlayerController(this);this.environment.populate();this.director.populate();this.objectives.populate();
  }
  nextId():number { return ++this.source.id; }
  emit(event:GameEvent):void { this.source.events.push(event); }
  message(text:string):void { this.snapshot.message=text;this.messageTime=RULES.messageDuration; }
  advance(dt:number,input:InputFrame):void {
    this.capturePoses();this.world.syncBlockers();this.refreshSpatial();
    this.snapshot.elapsed+=dt;this.messageTime=Math.max(0,this.messageTime-dt);
    this.gunHeat=Math.max(0,this.gunHeat-dt*RULES.heatDecay);
    const scale=this.player.slowRemaining>0||(input.adrenaline&&this.player.adrenaline>=1)?RULES.slowScale:1;
    const worldDt=dt*scale;
    const time=this.snapshot.time;time.tick++;time.worldScale=scale;time.playerDelta=dt;time.worldDelta=worldDt;time.worldElapsed+=worldDt;
    this.controller.step(dt,input);this.creatures.step(worldDt);
    this.combat.step(worldDt);this.environment.step(worldDt);
    this.progression.pickups(worldDt);this.director.step(worldDt);this.objectives.step(dt);this.progression.step(dt);
    this.updateInteraction();
    this.snapshot.regionName=this.world.region(this.player).name;
    if(this.messageTime===0) this.snapshot.message='';
  }
  private updateInteraction():void {
    const executable=this.combat.executableTarget();
    if(executable) { this.snapshot.interaction={kind:'execute',x:executable.x,z:executable.z,id:executable.id};return; }
    this.snapshot.interaction=this.objectives.queryInteraction();
  }
  private capturePoses():void {
    Object.assign(this.player.previous,{x:this.player.x,z:this.player.z,angle:this.player.angle});
    for(const enemy of this.enemies) {
      if(!enemy.isDead) Object.assign(enemy.previous,{x:enemy.x,z:enemy.z,angle:enemy.angle});
    }
  }
  refreshSpatial():void {
    this.activeEnemies.length=0;
    for(const enemy of this.enemies) {
      if(enemy.isDead) {this.spatial.remove(enemy.id);continue;}
      this.activeEnemies.push(enemy);this.indexEnemy(enemy);
    }
  }
  indexEnemy(enemy:Enemy):void {
    const r=enemy.radius;
    this.spatial.upsert(enemy,{minX:enemy.x-r,maxX:enemy.x+r,minZ:enemy.z-r,maxZ:enemy.z+r});
  }
  choose(id:UpgradeId):void { this.progression.choose(id); }
}
