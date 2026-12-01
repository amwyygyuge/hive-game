import { ACESFilmicToneMapping, Color, PCFShadowMap, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import type { FrameTiming, GameEvent, GameSnapshot, Vec2 } from '../contracts';
import { AssetLibrary } from './AssetLibrary';
import { CameraRig } from './CameraRig';
import { Lighting } from './Lighting';
import { World } from './World';
import { ProceduralTextures } from './ProceduralTextures';
import { ActorView } from './ActorView';
import { SceneObjects } from './SceneObjects';
import { CombatEffects } from './CombatEffects';
import { ENEMY_MODELS, RENDER } from './config';
import { ImpactOverlay } from './ImpactOverlay';
import { PostProcessingPipeline } from './PostProcessing';
import { SceneEnvironment } from './SceneEnvironment';
import { VisibilityMask } from './VisibilityMask';
import { ContactShadows } from './ContactShadows';

import { WeaponFeedback } from './WeaponFeedback';
import { CorpseManager } from './CorpseManager';
import { DebrisPool } from './DebrisPool';
import { interpolatePose } from './interpolation';
import { WarningMarkers } from './WarningMarkers';
interface ContextHooks {lost:()=>void;restored:()=>void;failed:(error:unknown)=>void}
export interface DebugLayer {update(snapshot:GameSnapshot):void;dispose():void}

export class GameRenderer {
  readonly scene=new Scene();
  private readonly warnings=new WarningMarkers(this.scene);
  private readonly engine:WebGLRenderer;
  private readonly contextRecovery:WEBGL_lose_context|null;
  private readonly assets=new AssetLibrary();
  private readonly camera:CameraRig;
  private readonly lighting:Lighting;
  private readonly impacts:ImpactOverlay;
  private readonly textures:ProceduralTextures;
  private readonly pipeline:PostProcessingPipeline;
  private readonly environment:SceneEnvironment;
  private readonly actors=new Map<number,ActorView>();
  private readonly corpses=new CorpseManager();
  private readonly debris=new DebrisPool();
  private readonly feedback=new WeaponFeedback();
  private readonly present=new Set<number>();
  private readonly playerPose={x:0,z:28,angle:Math.PI};
  private readonly eventPosition=new Vector3();
  private readonly aim:Vec2={x:0,z:15};
  private readonly lifecycle=new AbortController();
  private player:ActorView|null=null;
  private world:World|null=null;
  private objects:SceneObjects|null=null;
  private effects:CombatEffects|null=null;
  private visibility:VisibilityMask|null=null;
  private contactShadows:ContactShadows|null=null;
  private debug:DebugLayer|null=null;
  private runId=-1;
  private elapsed=0;
  private isDisposed=false;
  private isLost=false;
  private hasInitialized=false;
  private pixelRatio=1;

  constructor(private readonly container:HTMLElement,private readonly hooks?:ContextHooks) {
    this.engine=new WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    // getExtension may return null after context loss; retain the restoration capability beforehand.
    this.contextRecovery=this.engine.getContext().getExtension('WEBGL_lose_context');
    this.engine.outputColorSpace=SRGBColorSpace;this.engine.toneMapping=ACESFilmicToneMapping;this.engine.toneMappingExposure=1.28;
    this.engine.shadowMap.type=PCFShadowMap;
    this.textures=new ProceduralTextures({anisotropy:Math.min(16,this.engine.capabilities.getMaxAnisotropy())});
    this.environment=new SceneEnvironment({renderer:this.engine,scene:this.scene,texture:this.textures.environment,intensity:RENDER.environmentIntensity});
    this.impacts=new ImpactOverlay(container);this.engine.domElement.setAttribute('aria-hidden','true');container.append(this.engine.domElement);
    this.scene.background=new Color(RENDER.background);this.camera=new CameraRig(container);
    this.lighting=new Lighting({scene:this.scene,flashlightCookie:this.textures.flashlightCookie});
    this.pipeline=new PostProcessingPipeline({renderer:this.engine,scene:this.scene,camera:this.camera.camera,size:{width:container.clientWidth,height:container.clientHeight},quality:'high'});
    this.pipeline.attachVolumetricSources({flashlight:this.lighting.flashlight,muzzle:this.lighting.muzzleLight,explosion:this.lighting.explosionLight});
    this.scene.add(this.corpses.group,this.debris.group);
    this.setPreferences({quality:'high',screenShake:true,showWarnings:false,reducedMotion:false});
    this.engine.domElement.addEventListener('webglcontextlost',this.loseContext,{signal:this.lifecycle.signal});
    this.engine.domElement.addEventListener('webglcontextrestored',this.restoreContext,{signal:this.lifecycle.signal});
  }

  async initialize(snapshot:GameSnapshot,onProgress?:(message:string)=>void):Promise<void> {
    await this.assets.initialize(snapshot,onProgress);
    if(this.isDisposed||this.hasInitialized) return;
    this.visibility=new VisibilityMask({width:snapshot.world.width,depth:snapshot.world.depth});
    this.world=new World({scene:this.scene,snapshot,textures:this.textures,assets:this.assets,visibility:this.visibility.uniforms});
    this.pipeline.attachLampLightmap(this.world.lampLightmap.uniforms);
    this.pipeline.attachVisibility(this.visibility.uniforms);
    this.objects=new SceneObjects(this.assets,snapshot);this.scene.add(this.objects.group);
    this.effects=new CombatEffects(this.scene,this.textures,{visibility:this.visibility.uniforms,mask:this.world.lampLightmap.uniforms});this.effects.seedScenery(snapshot);this.effects.setPixelRatio(this.pixelRatio);
    this.contactShadows=new ContactShadows(this.scene,{texture:this.textures.contactShadow,visibility:this.visibility.uniforms,mask:this.world.lampLightmap.uniforms});
    this.playerPose.x=snapshot.world.spawn.x;this.playerPose.z=snapshot.world.spawn.z;
    this.player=new ActorView(this.assets,{});this.scene.add(this.player.group);
    this.camera.update({player:snapshot.player,aim:this.aim,dt:1});this.hasInitialized=true;this.assets.preload();
  }
  isSceneReady(snapshot:GameSnapshot):boolean {return !this.isLost&&this.assets.isSceneReady(snapshot);}
  ensureScene(snapshot:GameSnapshot,progress?:(message:string)=>void):Promise<void> {return this.assets.ensureScene(snapshot,progress);}
  attachDebug(layer:DebugLayer):void {this.debug?.dispose();this.debug=layer;}

  render(snapshot:GameSnapshot,options:{timing:FrameTiming;events:readonly GameEvent[]}):void {
    if(!this.world||!this.player||!this.objects||!this.effects||this.isDisposed||this.isLost||!this.assets.isSceneReady(snapshot)) return;
    const {timing,events}=options;
    if(snapshot.runId!==this.runId) {this.resetRun();this.runId=snapshot.runId;}
    this.elapsed+=timing.playerDelta;this.feedback.update(timing.playerDelta);
    interpolatePose(snapshot.player,{alpha:timing.alpha,output:this.playerPose});
    this.aim.x=this.playerPose.x+Math.sin(snapshot.player.angle)*snapshot.player.flashlightRange;
    this.aim.z=this.playerPose.z+Math.cos(snapshot.player.angle)*snapshot.player.flashlightRange;
    this.camera.update({player:this.playerPose,aim:this.aim,dt:timing.realDelta});
    this.visibility?.update({renderer:this.engine,player:this.playerPose,solids:snapshot.world.solids,blockers:snapshot.world.blockers});
    this.player.updatePlayer(snapshot.player,timing);this.updateActors(snapshot,timing);
    this.contactShadows?.update({player:this.playerPose,snapshot,isVisible:this.isPointVisible});
    this.consumeEvents(events,snapshot);this.player.applyRecoil(this.feedback.recoil);this.animateCamera();
    this.world.updateVisibility(this.isPointVisible);
    this.objects.update(snapshot,this.isPointVisible);this.effects.update(snapshot,{dt:timing.worldDelta,events,alpha:timing.alpha});this.warnings.update(snapshot,this.isPointVisible);
    this.debris.update(timing.worldDelta);this.updateLight(snapshot,timing.playerDelta);this.world.updateGates(snapshot.gatePhase,snapshot.world.blockers);
    this.impacts.update(this.camera.camera,{dt:timing.playerDelta,events});this.debug?.update(snapshot);
    if(!this.feedback.isHoldingFrame||timing.isPaused) this.pipeline.render({elapsed:this.elapsed});
  }

  private consumeEvents(events:readonly GameEvent[],snapshot:GameSnapshot):void {
    for(const event of events) {
      this.feedback.consume(event,snapshot.player);this.debris.consume(event);
      switch(event.type) {
        case 'shot':this.eventPosition.set(event.x,1.05,event.z);this.lighting.flashMuzzle(this.eventPosition);this.lighting.muzzleScale=event.silenced?0.25:1;break;
        case 'hit':if(event.targetId!==undefined) this.actors.get(event.targetId)?.hit();break;
        case 'explosion':this.eventPosition.set(event.x,1,event.z);this.lighting.flashExplosion(this.eventPosition);break;
        case 'power':this.lighting.flickerPower();break;
        default:break;
      }
    }
  }
  private animateCamera():void {
    this.camera.camera.position.x+=Math.sin(this.elapsed*121)*this.feedback.shake;
    this.camera.camera.position.z+=Math.cos(this.elapsed*97)*this.feedback.shake;
    this.camera.camera.updateMatrixWorld();
  }
  private updateActors(snapshot:GameSnapshot,timing:FrameTiming):void {
    this.present.clear();
    for(const enemy of snapshot.enemies) {
      if(this.corpses.has(enemy.id)) continue;
      this.present.add(enemy.id);
      const range=Math.hypot(enemy.x-snapshot.player.x,enemy.z-snapshot.player.z),existing=this.actors.get(enemy.id);
      if(!existing&&(range>RENDER.cullDistance||!this.assets.has(ENEMY_MODELS[enemy.kind]))) continue;
      const actor=existing??new ActorView(this.assets,{enemy});
      if(!existing) {this.actors.set(enemy.id,actor);this.scene.add(actor.group);}
      actor.updateEnemy(enemy,{snapshot,timing,isInSight:this.isPointVisible(enemy)});
      if(enemy.isDead) {this.corpses.add(enemy,actor);actor.dispose();this.actors.delete(enemy.id);}
    }
    for(const [id,actor] of this.actors) {
      if(this.present.has(id)) continue;
      actor.dispose();this.actors.delete(id);
    }
  }
  /** Render-side sight test: walls plus every active blocker, matching what the visibility mask darkens. */
  private readonly isPointVisible=(point:Vec2):boolean=>this.visibility?.isVisible(point)??true;
  private updateLight(snapshot:GameSnapshot,dt:number):void {
    this.lighting.update({batteriesCollected:snapshot.batteriesCollected,player:this.playerPose,aim:this.aim,elapsed:this.elapsed,dt});
    this.lighting.flashlight.distance=snapshot.player.flashlightRange*1.7;
    const collectedZones=[...new Set(snapshot.batteries.filter(battery=>battery.isCollected).map(battery=>battery.zoneId))];
    this.world!.setLighting(collectedZones,snapshot.batteriesCollected);
    this.world!.updateFacade(this.playerPose,this.camera.camera.position,dt);
    this.world!.lampLightmap.uniforms.time.value=this.elapsed;
  }
  setPreferences(options:{quality:'low'|'high';screenShake:boolean;showWarnings:boolean;reducedMotion:boolean}):void {
    this.feedback.isReducedMotion=options.reducedMotion||!options.screenShake||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.pixelRatio=Math.min(options.quality==='low'?1:RENDER.maxPixelRatio,window.devicePixelRatio);
    this.engine.setPixelRatio(this.pixelRatio);
    this.engine.shadowMap.enabled=options.quality==='high';
    this.pipeline.setQuality(options.quality);this.effects?.setPixelRatio(this.pixelRatio);this.warnings.setEnabled(options.showWarnings);this.resize();
  }
  aimFromScreen(clientX:number,clientY:number):Vec2 {return this.camera.aimFromScreen(clientX,clientY);}
  resize():void {
    this.camera.resize();
    const width=this.container.clientWidth,height=this.container.clientHeight;
    this.engine.setSize(width,height);
    this.pipeline.setSize({width,height,pixelRatio:this.pixelRatio});
  }
  getDiagnostics():object {return {assets:this.assets.getDiagnostics(),actors:this.actors.size,corpses:this.corpses.getDiagnostics(),debris:this.debris.activeCount,contact:this.contactShadows?.activeCount??0,contextLost:this.isLost,post:{bloom:this.pipeline.isBloomEnabled,volumetric:this.pipeline.isVolumetricEnabled,gpu:this.pipeline.gpuStats},calls:this.pipeline.sceneStats.calls,triangles:this.pipeline.sceneStats.triangles,geometries:this.engine.info.memory.geometries,textures:this.engine.info.memory.textures};}
  private readonly loseContext=(event:Event):void=>{event.preventDefault();this.isLost=true;this.hooks?.lost();};
  private readonly restoreContext=():void=>{
    void this.engine.compileAsync(this.scene,this.camera.camera).then(()=>{if(!this.isDisposed) {this.isLost=false;this.hooks?.restored();}}).catch(error=>this.hooks?.failed(error));
  };
  requestContextRestore():void {this.contextRecovery?.restoreContext();}
  simulateContextLoss():void {
    if(import.meta.env.DEV) this.contextRecovery?.loseContext();
  }
  private resetRun():void {
    this.objects?.reset();
    this.effects?.reset();this.actors.forEach(actor=>actor.dispose());this.actors.clear();this.corpses.reset();this.debris.reset();this.feedback.reset();this.impacts.reset();this.warnings.reset();
  }
  dispose():void {
    if(this.isDisposed) return;
    this.isDisposed=true;this.lifecycle.abort();this.debug?.dispose();this.resetRun();
    this.player?.dispose();this.objects?.dispose();this.world?.dispose();this.visibility?.dispose();this.contactShadows?.dispose();this.effects?.dispose();this.debris.dispose();this.corpses.dispose();this.impacts.dispose();this.warnings.dispose();
    this.pipeline.dispose();this.environment.dispose();this.assets.dispose();this.textures.dispose();this.lighting.dispose();this.engine.dispose();this.engine.domElement.remove();
  }
}
