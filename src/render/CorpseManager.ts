import { BufferGeometry, Group, InstancedMesh, Material, Matrix4, Mesh, MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three';
import type { EnemyView } from '../contracts';
import type { ActorView } from './ActorView';

const PAGE_SIZE=32;
interface Part {geometry:BufferGeometry;material:Material|Material[]}
interface Batch {parts:Part[];pages:InstancedMesh[][];count:number}

/** Bake each species/sever state once. Corpses retain their geometry without animation mixers or bones. */
export class CorpseManager {
  readonly group=new Group();
  private readonly batches=new Map<string,Batch>();
  private readonly ids=new Set<number>();
  private readonly vertex=new Vector3();

  has(id:number):boolean {return this.ids.has(id);}

  add(enemy:EnemyView,actor:ActorView):void {
    if(this.ids.has(enemy.id)) return;
    actor.group.updateMatrixWorld(true);
    const key=`${enemy.kind}:${enemy.isSevered}`;
    const batch=this.batches.get(key)??this.bake(actor);
    this.batches.set(key,batch);
    const pageIndex=Math.floor(batch.count/PAGE_SIZE),slot=batch.count%PAGE_SIZE;
    const page=batch.pages[pageIndex]??this.createPage(batch);
    for(const mesh of page) {mesh.setMatrixAt(slot,actor.group.matrixWorld);mesh.count=slot+1;mesh.instanceMatrix.needsUpdate=true;}
    batch.count++;this.ids.add(enemy.id);
  }

  private bake(actor:ActorView):Batch {
    const inverse=actor.group.matrixWorld.clone().invert(),parts:Part[]=[];
    actor.model.root.traverse(object=>{
      if(!(object instanceof Mesh)||!object.visible) return;
      const geometry=object.geometry.clone(),positions=geometry.getAttribute('position');
      if(object instanceof SkinnedMesh) {
        object.skeleton.update();
        for(const index of Array.from({length:positions.count},(_,i)=>i)) {
          this.vertex.fromBufferAttribute(positions,index);object.applyBoneTransform(index,this.vertex);
          positions.setXYZ(index,this.vertex.x,this.vertex.y,this.vertex.z);
        }
        geometry.deleteAttribute('skinIndex');geometry.deleteAttribute('skinWeight');geometry.computeVertexNormals();
      }
      geometry.applyMatrix4(new Matrix4().multiplyMatrices(inverse,object.matrixWorld));
      const material=Array.isArray(object.material)?object.material.map(item=>this.copyMaterial(item)):this.copyMaterial(object.material);
      parts.push({geometry,material});
    });
    return {parts,pages:[],count:0};
  }

  private copyMaterial(material:Material):Material {
    if(!(material instanceof MeshStandardMaterial)) return material.clone();
    const copy=new MeshStandardMaterial().copy(material);copy.color.multiplyScalar(0.45);copy.emissive.set(0x000000);return copy;
  }

  private createPage(batch:Batch):InstancedMesh[] {
    const page=batch.parts.map(part=>{
      const mesh=new InstancedMesh(part.geometry,part.material,PAGE_SIZE);
      mesh.count=0;mesh.receiveShadow=true;mesh.frustumCulled=false;this.group.add(mesh);return mesh;
    });
    batch.pages.push(page);return page;
  }

  reset():void {
    for(const batch of this.batches.values()) {
      for(const page of batch.pages) for(const mesh of page) {mesh.removeFromParent();mesh.dispose();}
      for(const part of batch.parts) {part.geometry.dispose();for(const material of Array.isArray(part.material)?part.material:[part.material]) material.dispose();}
    }
    this.batches.clear();this.ids.clear();
  }
  getDiagnostics():object {return {corpses:this.ids.size,templates:this.batches.size,pages:[...this.batches.values()].reduce((sum,batch)=>sum+batch.pages.length,0)};}
  dispose():void {this.reset();this.group.removeFromParent();}
}
