import { AnimationMixer, Box3, Group, Material, Mesh, MeshStandardMaterial, SkinnedMesh, Texture, Vector3 } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GameSnapshot } from '../contracts';
import { ENEMY_MODELS, MODEL, WEAPON_MODELS } from './config';

import { AssetManager } from '../app/AssetManager';
const URLS = import.meta.glob<string>('/assets-tuned/*.glb', { query: '?url', import: 'default', eager: true });
const LOAD_CONCURRENCY = 4;
// With an environment probe present, glossier/metal parts can catch highlights; the clamp only stops mirror-like Polyfork defaults.
const MATERIAL_LIMITS = { minRoughness: 0.42, maxMetalness: 0.7 } as const;
interface Asset { gltf: GLTF; bounds: Box3; size: Vector3 }
export interface ModelInstance { root: Group; asset: Asset; mixer: AnimationMixer; materials: MeshStandardMaterial[]; dispose: () => void }

export class AssetLibrary {
  private readonly loader = new GLTFLoader();
  private readonly cache=new AssetManager<Asset>({load:(name,signal)=>this.loadModel(name,signal),release:asset=>this.disposeRoot(asset.gltf.scene)});
  private readonly instances=new Set<ModelInstance>();
  private isDisposed=false;

  async initialize(snapshot:GameSnapshot,progress?:(message:string)=>void):Promise<void> {
    const core=[MODEL.player,...Object.values(MODEL),WEAPON_MODELS[snapshot.player.weapon],...snapshot.world.buildings.map(item=>item.model),...snapshot.world.decorations.map(item=>item.model),...this.nearbyModels(snapshot)];
    await this.loadBatch([...new Set(core)],progress);
  }

  preload():void {
    void this.loadBatch([...new Set([...Object.values(ENEMY_MODELS),...Object.values(WEAPON_MODELS)])]).catch(()=>undefined);
  }

  isSceneReady(snapshot:GameSnapshot):boolean {
    if(!this.has(WEAPON_MODELS[snapshot.player.weapon])) return false;
    for(const enemy of snapshot.enemies) {
      if(Math.hypot(enemy.x-snapshot.player.x,enemy.z-snapshot.player.z)<32&&!this.has(ENEMY_MODELS[enemy.kind])) return false;
    }
    return true;
  }
  ensureScene(snapshot:GameSnapshot,progress?:(message:string)=>void):Promise<void> {return this.loadBatch(this.nearbyModels(snapshot),progress);}
  has(name:string):boolean {return this.cache.get(name)!==undefined;}

  private nearbyModels(snapshot:GameSnapshot):string[] {
    const names=[WEAPON_MODELS[snapshot.player.weapon]];
    for(const enemy of snapshot.enemies) {
      if(Math.hypot(enemy.x-snapshot.player.x,enemy.z-snapshot.player.z)<32) names.push(ENEMY_MODELS[enemy.kind]);
    }
    return [...new Set(names)];
  }

  private async loadBatch(names:string[],progress?:(message:string)=>void):Promise<void> {
    const queue=names.filter(name=>!this.has(name));
    await Promise.all(Array.from({length:LOAD_CONCURRENCY},async()=>{
      while(queue.length&&!this.isDisposed) {
        const name=queue.shift()!;progress?.(`加载本地模型 · ${name}`);await this.cache.load(name);
      }
    }));
  }

  private async loadModel(name:string,signal:AbortSignal):Promise<Asset> {
    const url=URLS[`/assets-tuned/${name}.glb`];
    if(!url) throw new Error(`缺少本地模型 ${name}.glb`);
    const response=await fetch(url,{signal});
    if(!response.ok) throw new Error(`${name}.glb: HTTP ${response.status}`);
    const gltf=await this.loader.parseAsync(await response.arrayBuffer(),new URL('.',new URL(url,location.href)).href);
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(object=>{
      if(!(object instanceof Mesh)) return;
      object.castShadow=true;object.receiveShadow=true;object.frustumCulled=!(object instanceof SkinnedMesh);
      for(const material of Array.isArray(object.material)?object.material:[object.material]) {
        if(material instanceof MeshStandardMaterial) {material.roughness=Math.max(material.roughness,MATERIAL_LIMITS.minRoughness);material.metalness=Math.min(material.metalness,MATERIAL_LIMITS.maxMetalness);}
      }
    });
    const bounds=new Box3().setFromObject(gltf.scene);
    return {gltf,bounds,size:bounds.getSize(new Vector3())};
  }

  create(name:string):ModelInstance {
    const asset=this.cache.get(name);
    if(!asset) throw new Error(`模型尚未加载：${name}`);
    const root=clone(asset.gltf.scene) as Group,copies=new Map<Material,Material>();
    const materials:MeshStandardMaterial[]=[];
    const copy=(material:Material):Material=>{
      const existing=copies.get(material);
      if(existing) return existing;
      const result=material.clone();copies.set(material,result);
      if(result instanceof MeshStandardMaterial) materials.push(result);
      return result;
    };
    root.traverse(object=>{if(object instanceof Mesh) object.material=Array.isArray(object.material)?object.material.map(copy):copy(object.material);});
    const mixer=new AnimationMixer(root);
    const instance:ModelInstance={root,asset,mixer,materials,dispose:()=>{
      if(!this.instances.delete(instance)) return;
      mixer.stopAllAction();mixer.uncacheRoot(root);copies.forEach(material=>material.dispose());
      const skeletons=new Set<SkinnedMesh['skeleton']>();
      root.traverse(object=>{if(object instanceof SkinnedMesh) skeletons.add(object.skeleton);});
      skeletons.forEach(skeleton=>skeleton.dispose());root.removeFromParent();
    }};
    this.instances.add(instance);return instance;
  }

  getDiagnostics():object {return {...this.cache.getDiagnostics(),instances:this.instances.size,disposed:this.isDisposed};}

  dispose():void {
    if(this.isDisposed) return;
    this.isDisposed=true;
    for(const instance of this.instances) instance.dispose();
    this.cache.dispose();
  }

  private disposeRoot(root:Group):void {
    const geometries=new Set<Mesh['geometry']>(),materials=new Set<Material>(),textures=new Set<Texture>();
    root.traverse(object=>{
      if(!(object instanceof Mesh)) return;
      geometries.add(object.geometry);
      for(const material of Array.isArray(object.material)?object.material:[object.material]) {
        materials.add(material);
        for(const value of Object.values(material)) {if(value instanceof Texture) textures.add(value);}
      }
      if(object instanceof SkinnedMesh) object.skeleton.dispose();
    });
    geometries.forEach(item=>item.dispose());materials.forEach(item=>item.dispose());textures.forEach(item=>item.dispose());
  }
}
