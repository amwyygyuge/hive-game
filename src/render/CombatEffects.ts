import { BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, Matrix4, type Material, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Points, PointsMaterial, Quaternion, Scene, Vector3, BoxGeometry } from 'three';
import type { GameEvent, GameSnapshot } from '../contracts';
import { BLOOD_GREEN, RENDER } from './config';
import type { ProceduralTextures } from './ProceduralTextures';
import { applyVisibilityFade, type LampLightmapUniforms, type VisibilityUniforms } from './MaterialEffects';

const FX={particles:320,stains:800,shots:512,gravity:5,ground:0.045,particleLife:0.5} as const;
const STAIN_ROUGHNESS=0.32;
const ARMOR_SPARK=0xd8c9a6;
const TRACER_OVERDRIVE=2.2;
interface Particle {life:number;vx:number;vy:number;vz:number}

export class CombatEffects {
  private readonly positions=new Float32Array(FX.particles*3);
  private readonly colors=new Float32Array(FX.particles*3);
  private readonly particles:Particle[]=Array.from({length:FX.particles},()=>({life:0,vx:0,vy:0,vz:0}));
  private readonly geometry=new BufferGeometry();
  private readonly points:Points;
  private readonly stains:InstancedMesh;
  private readonly shots:InstancedMesh;
  private readonly matrix=new Matrix4();
  private readonly position=new Vector3();
  private readonly rotation=new Quaternion();
  private readonly scale=new Vector3();
  private particleCursor=0;
  private stainCursor=0;
  private readonly upAxis=new Vector3(0,1,0);
  private readonly shotColor=new Color();
  private regions:GameSnapshot['world']['regions']=[];

  constructor(scene:Scene,textures:ProceduralTextures,maskOptions:{visibility:VisibilityUniforms;mask:LampLightmapUniforms}) {
    this.geometry.setAttribute('position',new BufferAttribute(this.positions,3));
    this.geometry.setAttribute('color',new BufferAttribute(this.colors,3));
    const pointsMaterial=new PointsMaterial({size:RENDER.particlePixels,map:textures.particle,vertexColors:true,transparent:true,opacity:0.95,depthWrite:false,alphaTest:0.02});
    applyVisibilityFade(pointsMaterial,{...maskOptions,channel:'alpha'});
    this.points=new Points(this.geometry,pointsMaterial);
    this.points.frustumCulled=false;
    const stainMaterial=new MeshStandardMaterial({map:textures.blood,transparent:true,opacity:0.85,depthWrite:false,roughness:STAIN_ROUGHNESS,metalness:0.05,side:DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
    applyVisibilityFade(stainMaterial,{...maskOptions,channel:'alpha'});
    this.stains=new InstancedMesh(new PlaneGeometry(1,1),stainMaterial,FX.stains);
    this.stains.count=0;this.stains.frustumCulled=false;
    const shotMaterial=new MeshBasicMaterial({color:new Color(TRACER_OVERDRIVE,TRACER_OVERDRIVE,TRACER_OVERDRIVE)});
    applyVisibilityFade(shotMaterial,{...maskOptions,channel:'color'});
    this.shots=new InstancedMesh(new BoxGeometry(0.045,0.045,1),shotMaterial,FX.shots);
    this.shots.count=0;this.shots.frustumCulled=false;
    scene.add(this.points,this.stains,this.shots);
  }

  /** Point sprites are sized in drawing-buffer pixels, so keep them the same apparent size across pixel ratios. */
  setPixelRatio(pixelRatio:number):void {(this.points.material as PointsMaterial).size=RENDER.particlePixels*pixelRatio;}

  seedScenery(snapshot:GameSnapshot):void {
    this.regions=snapshot.world.regions;
    this.paintScenery();
  }

  private paintScenery():void {
    for(const region of this.regions) {
      if(region.width<8||region.depth<8) continue;
      for(const index of Array.from({length:region.tier*5},(_,i)=>i)) {
        const x=region.x+Math.sin(index*5.7+region.id)*region.width*0.35;
        const z=region.z+Math.cos(index*3.3+region.id)*region.depth*0.35;
        this.splat({type:'kill',x,z,kind:index%3===0?'bug':'ghoul'});
      }
    }
  }

  update(snapshot:GameSnapshot,args:{dt:number;events:readonly GameEvent[];alpha:number}):void {
    for(const event of args.events) this.consume(event);
    this.animateParticles(args.dt);
    this.drawShots(snapshot,args.alpha);
  }

  private consume(event:GameEvent):void {
    switch(event.type) {
      case 'kill':case 'execute':this.splat(event);this.burst(event,18);break;
      case 'sever':this.splat(event);this.burst(event,12);break;
      case 'hit':this.burst(event,event.hit?.isArmored?7:5,event.hit?.isArmored?ARMOR_SPARK:undefined);break;
      case 'explosion':this.burst(event,36);break;
      case 'shot':this.burst(event,2);break;
      case 'propHit':this.burst(event,5);break;
      default:break;
    }
  }

  private burst(event:GameEvent,count:number,colorOverride?:number):void {
    const color=new Color(colorOverride ?? (event.type==='shot'?0xd5ac6b:event.type==='explosion'?0xff9654:event.type==='propHit'?0xe2c98f:event.kind&&BLOOD_GREEN.has(event.kind)?0x8ed94b:0xbf3d43));
    for(const index of Array.from({length:count},(_,i)=>i)) {
      const slot=this.particleCursor++%FX.particles,particle=this.particles[slot],offset=slot*3;
      const angle=(index*2.399+this.particleCursor)*Math.PI;
      particle.life=FX.particleLife;particle.vx=Math.sin(angle)*2;particle.vz=Math.cos(angle)*2;particle.vy=2+index%3;
      this.positions[offset]=event.x;this.positions[offset+1]=0.8;this.positions[offset+2]=event.z;
      this.colors[offset]=color.r;this.colors[offset+1]=color.g;this.colors[offset+2]=color.b;
    }
    this.geometry.attributes.color.needsUpdate=true;
  }

  private splat(event:GameEvent):void {
    const slot=this.stainCursor++%FX.stains;
    this.position.set(event.x,FX.ground+slot*0.00001,event.z);
    this.rotation.setFromAxisAngle(new Vector3(1,0,0),-Math.PI/2);
    this.scale.set(1.4+slot%3*0.2,1.2+slot%2*0.3,1);
    this.matrix.compose(this.position,this.rotation,this.scale);this.stains.setMatrixAt(slot,this.matrix);
    this.stains.setColorAt(slot,new Color(event.kind&&BLOOD_GREEN.has(event.kind)?0x6c8b35:0xa6363e));
    this.stains.count=Math.min(FX.stains,this.stainCursor);this.stains.instanceMatrix.needsUpdate=true;
    if(this.stains.instanceColor) this.stains.instanceColor.needsUpdate=true;
  }

  private animateParticles(dt:number):void {
    for(const [index,particle] of this.particles.entries()) {
      const offset=index*3;particle.life-=dt;
      if(particle.life<=0) {this.positions[offset+1]=-99;continue;}
      particle.vy-=FX.gravity*dt;
      this.positions[offset]+=particle.vx*dt;this.positions[offset+1]+=particle.vy*dt;this.positions[offset+2]+=particle.vz*dt;
    }
    this.geometry.attributes.position.needsUpdate=true;
  }

  private drawShots(snapshot:GameSnapshot,alpha:number):void {
    const count=Math.min(snapshot.projectiles.length,FX.shots);
    for(const [index,shot] of snapshot.projectiles.entries()) {
      if(index>=count) break;
      this.position.set(shot.previous.x+(shot.x-shot.previous.x)*alpha,1.05,shot.previous.z+(shot.z-shot.previous.z)*alpha);this.rotation.setFromAxisAngle(this.upAxis,shot.angle);
      this.scale.set(shot.isRocket?4:1,shot.isRocket?4:1,shot.isEnemy?0.3:0.65);
      this.matrix.compose(this.position,this.rotation,this.scale);this.shots.setMatrixAt(index,this.matrix);
      this.shotColor.set(shot.isEnemy?0x9aff55:shot.isRocket?0xff8754:0xffe3ab);this.shots.setColorAt(index,this.shotColor);
    }
    this.shots.count=count;this.shots.instanceMatrix.needsUpdate=true;
    if(this.shots.instanceColor) this.shots.instanceColor.needsUpdate=true;
  }

  reset():void {this.stains.count=0;this.stainCursor=0;this.particles.forEach(p=>p.life=0);this.paintScenery();}
  dispose():void {
    this.stains.dispose();this.shots.dispose();
    for(const mesh of [this.stains,this.shots,this.points]) {mesh.removeFromParent();mesh.geometry.dispose();(mesh.material as Material).dispose();}
  }
}
