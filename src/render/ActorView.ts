import { AnimationAction, Box3, DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from 'three';
import type { EnemyView, FrameTiming, GameSnapshot, PlayerView, WeaponId } from '../contracts';
import { AssetLibrary, type ModelInstance } from './AssetLibrary';
import { applyActorFx, type ActorFxUniforms } from './MaterialEffects';
import { ENEMY_MODELS, FLYING, MODEL, RENDER, SEVER_BONES, WEAPON_MODELS } from './config';
import { pickClipName } from './enemyStates';
import { interpolatePose } from './interpolation';
import { WEAPON_LENGTH, WEAPON_MOUNT } from '../domain/WeaponGeometry';
import { ArmAim } from './ArmAim';

const ACTOR = { idle:'Idle', run:'Run', walk:'Walk', shadowRange:18, eliteScale:1.2, corpseTilt:1.35, floatingHeight:1.2, flashDecay:7, baseRim:0.08, eliteRim:0.34, nightVisionRim:0.75, executeRim:0.4, playerRim:0.14 } as const;
const RIM_COLORS = { player:0xa9d8e8, enemy:0x8fb6c4, elite:0xd9a066, nightVision:0x3bf7c0, execute:0xffc871 } as const;
const ELITE_RING = { inner:0.62, outer:0.8, segments:28, y:0.035, opacity:0.5, pulse:2.4, amplitude:0.12 } as const;

export class ActorView {
  readonly group=new Group();
  readonly model:ModelInstance;
  private readonly fx:ActorFxUniforms[];
  private readonly animationNames:string[];
  private action:AnimationAction|null=null;
  private clip='';
  private flash=0;
  private hasSevered=false;
  private weapon:ModelInstance|null=null;
  private weaponId:WeaponId|null=null;
  private readonly weaponAnchor=new Group();
  private readonly previous=new Vector3();
  private isPlaced=false;
  private readonly mimic:ModelInstance|null;
  private readonly eliteRing:Mesh|null;
  private readonly pose={x:0,z:0,angle:0};
  private readonly meshes:Mesh[]=[];
  private hasShadow=true;
  private readonly arms=new ArmAim();
  private readonly grip=new Vector3();
  private readonly bend=new Vector3();

  constructor(private readonly assets:AssetLibrary,options:{enemy?:EnemyView}) {
    const enemy=options.enemy;
    this.model=assets.create(enemy?ENEMY_MODELS[enemy.kind]:MODEL.player);
    this.fx=this.model.materials.map(material=>applyActorFx(material));
    this.animationNames=this.model.asset.gltf.animations.map(clip=>clip.name);
    this.group.add(this.model.root);
    this.model.root.traverse(object=>{if(object instanceof Mesh) this.meshes.push(object);});
    this.mimic=enemy?.kind==='mimic'?assets.create(MODEL.battery):null;
    this.alignModel();
    this.eliteRing=enemy?.isElite?this.createEliteRing():null;
    if(this.eliteRing) this.group.add(this.eliteRing);
    if(this.mimic) {this.mimic.root.scale.setScalar(0.35);this.group.add(this.mimic.root);}
    if(!enemy) this.attachWeaponAnchor();
  }

  private alignModel():void {
    const bounds=this.model.asset.bounds;
    this.model.root.position.x-=(bounds.min.x+bounds.max.x)/2;
    this.model.root.position.z-=(bounds.min.z+bounds.max.z)/2;
    this.model.root.position.y-=bounds.min.y;
  }

  private createEliteRing():Mesh {
    const geometry=new RingGeometry(ELITE_RING.inner,ELITE_RING.outer,ELITE_RING.segments);
    const material=new MeshBasicMaterial({color:RIM_COLORS.elite,transparent:true,opacity:ELITE_RING.opacity,depthWrite:false,side:DoubleSide});
    const ring=new Mesh(geometry,material);
    ring.rotation.x=-Math.PI/2;ring.position.y=ELITE_RING.y;ring.renderOrder=2;
    return ring;
  }

  private attachWeaponAnchor():void {
    this.weaponAnchor.position.set(WEAPON_MOUNT.right,WEAPON_MOUNT.height,WEAPON_MOUNT.forward);
    this.group.add(this.weaponAnchor);
  }

  updatePlayer(player:PlayerView,timing:FrameTiming):void {
    const pose=interpolatePose(player,{alpha:timing.alpha,output:this.pose});
    this.place({...pose,height:0});
    this.group.rotation.z=player.hp<=0?ACTOR.corpseTilt:0;
    this.playClip(player.isMoving?ACTOR.run:ACTOR.idle,timing.playerDelta);
    this.equipWeapon(player.weapon);
    this.weaponAnchor.rotation.x=player.reloadRemaining>0?-0.45:0;
    this.fx.forEach(fx=>{fx.rimColor.value.set(RIM_COLORS.player);fx.rimStrength.value=ACTOR.playerRim;fx.flashStrength.value=player.invulnerable>0?0.1:0;});
  }

  applyRecoil(strength:number):void {
    this.weaponAnchor.position.z=WEAPON_MOUNT.forward-strength;
    this.weaponAnchor.rotation.x-=strength*2;
    this.group.updateWorldMatrix(true,true);
    this.grip.set(WEAPON_MOUNT.right,WEAPON_MOUNT.height,WEAPON_MOUNT.forward+0.08-strength);this.group.localToWorld(this.grip);
    this.bend.set(Math.cos(this.group.rotation.y),-0.5,-Math.sin(this.group.rotation.y));
    this.arms.solve(this.model.root,{side:'Right',target:this.grip,bend:this.bend});
    this.grip.set(WEAPON_MOUNT.right-0.08,WEAPON_MOUNT.height-0.08,WEAPON_MOUNT.forward+0.28-strength);this.group.localToWorld(this.grip);
    this.bend.negate();this.arms.solve(this.model.root,{side:'Left',target:this.grip,bend:this.bend});
  }

  private equipWeapon(id:WeaponId):void {
    if(this.weaponId===id) return;
    this.weapon?.dispose();this.weapon=this.assets.create(WEAPON_MODELS[id]);this.weaponId=id;
    const size=this.weapon.asset.size;
    this.weapon.root.rotation.y=size.x>size.z?Math.PI/2:0;
    this.weapon.root.scale.multiplyScalar(WEAPON_LENGTH[id]/Math.max(size.x,size.z));
    this.weapon.root.updateMatrixWorld(true);
    const bounds=new Box3().setFromObject(this.weapon.root);
    this.weapon.root.position.set(-(bounds.min.x+bounds.max.x)/2,-(bounds.min.y+bounds.max.y)/2,-bounds.min.z);
    this.weaponAnchor.add(this.weapon.root);
  }

  updateEnemy(enemy:EnemyView,options:{snapshot:GameSnapshot;timing:FrameTiming;isInSight:boolean}):void {
    const {snapshot,timing}=options,p=snapshot.player,dt=timing.worldDelta;
    const range=Math.hypot(p.x-enemy.x,p.z-enemy.z);
    const isHidden=enemy.state==='underground'||enemy.state==='hidden'||enemy.state==='warning';
    this.group.visible=range<RENDER.cullDistance&&!isHidden&&options.isInSight;
    if(!this.group.visible&&!enemy.isDead) return;
    const floating=FLYING.has(enemy.kind)&&!enemy.isSevered&&!enemy.isDead;
    const height=floating?ACTOR.floatingHeight+Math.sin(snapshot.time.worldElapsed*2+enemy.id)*0.15:0;
    const pose=interpolatePose(enemy,{alpha:enemy.isDead?1:timing.alpha,output:this.pose});
    this.place({...pose,height});
    const isDown=enemy.isDead||enemy.state==='feigning';
    this.group.rotation.z=isDown?ACTOR.corpseTilt:0;
    const scale=enemy.isElite?ACTOR.eliteScale:1;
    this.group.scale.setScalar(scale);
    this.updateMimic(enemy);
    if(this.eliteRing) {
      this.eliteRing.visible=!enemy.isDead;
      (this.eliteRing.material as MeshBasicMaterial).opacity=ELITE_RING.opacity+Math.sin(snapshot.time.worldElapsed*ELITE_RING.pulse+enemy.id)*ELITE_RING.amplitude;
    }
    this.animateEnemy(enemy,{dt,elapsed:snapshot.time.worldElapsed});
    this.updateMaterials(enemy,{dt:timing.playerDelta,range,nightVision:p.nightVision});
    const hasShadow=range<ACTOR.shadowRange&&!enemy.isDead;
    if(hasShadow!==this.hasShadow) {this.hasShadow=hasShadow;for(const mesh of this.meshes) mesh.castShadow=hasShadow;}
  }

  private place(args:{x:number;z:number;angle:number;height:number}):void {
    this.previous.copy(this.group.position);
    this.group.position.set(args.x,args.height,args.z);
    this.group.rotation.y=args.angle;
    if(!this.isPlaced) {this.previous.copy(this.group.position);this.isPlaced=true;}
  }

  private updateMimic(enemy:EnemyView):void {
    if(!this.mimic) return;
    const isDisguised=enemy.state==='disguised'&&!enemy.isDead;
    this.mimic.root.visible=isDisguised;this.model.root.visible=!isDisguised;
  }

  private animateEnemy(enemy:EnemyView,options:{dt:number;elapsed:number}):void {
    if(enemy.isSevered&&!this.hasSevered) this.sever(enemy);
    if(enemy.isDead||enemy.state==='feigning'||enemy.state==='dormant') {this.playClip(ACTOR.idle,0);return;}
    const speed=options.dt>0?this.previous.distanceTo(this.group.position)/options.dt:0;
    this.playClip(pickClipName({kind:enemy.kind,available:this.animationNames,speed})??ACTOR.idle,options.dt);
    switch(enemy.state) {
      case 'leaping':this.group.position.y+=Math.sin(Math.min(1,enemy.stateTime/0.45)*Math.PI)*1.8;break;
      case 'chargeWarning':case 'swelling':this.group.scale.multiplyScalar(1+Math.sin(options.elapsed*30)*0.07);break;
      default:break;
    }
    if(enemy.kind==='cocoon') this.group.scale.multiplyScalar(1+Math.sin(options.elapsed*4)*0.08);
    if(enemy.kind==='moth') this.group.rotation.y=0;
  }

  private sever(enemy:EnemyView):void {
    this.hasSevered=true;
    for(const name of SEVER_BONES[enemy.kind]??[]) {
      const bone=this.model.root.getObjectByName(name);
      if(bone) bone.scale.multiplyScalar(0.08);
    }
  }

  private updateMaterials(enemy:EnemyView,options:{dt:number;range:number;nightVision:boolean}):void {
    this.flash=Math.max(0,this.flash-options.dt*ACTOR.flashDecay);
    const isNightVision=options.nightVision&&options.range<RENDER.nightVisionRange;
    for(const fx of this.fx) {
      const rim=this.rimStyle(enemy,isNightVision);
      fx.flashStrength.value=this.flash;
      fx.rimStrength.value=rim.strength;
      fx.rimColor.value.set(rim.color);
      fx.tint.value.set(enemy.isDead?0x693c3b:0xffffff);
      if(enemy.isExecutable&&!enemy.isDead) {fx.rimColor.value.set(RIM_COLORS.execute);fx.rimStrength.value=ACTOR.executeRim+Math.sin(enemy.stateTime*12)*0.3;}
    }
  }

  private rimStyle(enemy:EnemyView,isNightVision:boolean):{color:number;strength:number} {
    if(isNightVision) return {color:RIM_COLORS.nightVision,strength:ACTOR.nightVisionRim};
    if(enemy.isElite) return {color:RIM_COLORS.elite,strength:ACTOR.eliteRim};
    return {color:RIM_COLORS.enemy,strength:ACTOR.baseRim};
  }

  hit():void {this.flash=0.7;}

  private playClip(name:string,dt:number):void {
    const clip=this.model.asset.gltf.animations.find(item=>item.name.toLowerCase()===name.toLowerCase())??this.model.asset.gltf.animations[0];
    if(!clip) return;
    if(this.clip!==clip.name) {
      this.action?.fadeOut(0.15);this.action=this.model.mixer.clipAction(clip);this.action.reset().fadeIn(0.15).play();this.clip=clip.name;
    }
    this.model.mixer.update(dt);
  }

  dispose():void {
    this.weapon?.dispose();this.mimic?.dispose();this.model.dispose();
    if(this.eliteRing) {this.eliteRing.geometry.dispose();(this.eliteRing.material as MeshBasicMaterial).dispose();}
    this.group.removeFromParent();
  }
}
