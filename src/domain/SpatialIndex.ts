import type { Vec2 } from '../contracts';

const CELL_SIZE = 4;
interface Bounds { minX:number;maxX:number;minZ:number;maxZ:number }
interface Entry<T> { value:T;cells:string[];stamp:number;bounds:Bounds }

/** Broad phase only: callers retain the authoritative shape / visibility tests. */
export class SpatialIndex<T extends {id:number}> {
  private readonly cells=new Map<string,Set<number>>();
  private readonly entries=new Map<number,Entry<T>>();
  private stamp=0;
  private candidates=0;
  private queries=0;

  upsert(value:T,bounds:Bounds):void {
    const existing=this.entries.get(value.id);
    if(existing&&Math.floor(bounds.minX/CELL_SIZE)===existing.bounds.minX&&Math.floor(bounds.maxX/CELL_SIZE)===existing.bounds.maxX&&Math.floor(bounds.minZ/CELL_SIZE)===existing.bounds.minZ&&Math.floor(bounds.maxZ/CELL_SIZE)===existing.bounds.maxZ) {existing.value=value;return;}
    const keys=this.keys(bounds);this.remove(value.id);
    this.entries.set(value.id,{value,cells:keys,stamp:0,bounds:{minX:Math.floor(bounds.minX/CELL_SIZE),maxX:Math.floor(bounds.maxX/CELL_SIZE),minZ:Math.floor(bounds.minZ/CELL_SIZE),maxZ:Math.floor(bounds.maxZ/CELL_SIZE)}});
    for(const key of keys) {
      const bucket=this.cells.get(key)??new Set<number>();bucket.add(value.id);this.cells.set(key,bucket);
    }
  }

  remove(id:number):void {
    const entry=this.entries.get(id);
    if(!entry) return;
    for(const key of entry.cells) {
      const bucket=this.cells.get(key);bucket?.delete(id);
      if(bucket?.size===0) this.cells.delete(key);
    }
    this.entries.delete(id);
  }

  query(bounds:Bounds,output:T[]):void {
    output.length=0;this.stamp++;this.queries++;
    const cursor={x:Math.floor(bounds.minX/CELL_SIZE),z:Math.floor(bounds.minZ/CELL_SIZE)};
    while(cursor.z<=Math.floor(bounds.maxZ/CELL_SIZE)) {
      cursor.x=Math.floor(bounds.minX/CELL_SIZE);
      while(cursor.x<=Math.floor(bounds.maxX/CELL_SIZE)) {
        const bucket=this.cells.get(`${cursor.x}:${cursor.z}`);
        if(bucket) this.appendBucket(bucket,output);
        cursor.x++;
      }
      cursor.z++;
    }
  }

  private appendBucket(bucket:Set<number>,output:T[]):void {
    for(const id of bucket) {
      const entry=this.entries.get(id)!;
      if(entry.stamp===this.stamp) continue;
      entry.stamp=this.stamp;output.push(entry.value);this.candidates++;
    }
  }

  queryCircle(point:Vec2,options:{radius:number;output:T[]}):void {
    const r=options.radius;
    this.query({minX:point.x-r,maxX:point.x+r,minZ:point.z-r,maxZ:point.z+r},options.output);
  }

  private keys(bounds:Bounds):string[] {
    const keys:string[]=[],cursor={x:0,z:Math.floor(bounds.minZ/CELL_SIZE)};
    while(cursor.z<=Math.floor(bounds.maxZ/CELL_SIZE)) {
      cursor.x=Math.floor(bounds.minX/CELL_SIZE);
      while(cursor.x<=Math.floor(bounds.maxX/CELL_SIZE)) keys.push(`${cursor.x++}:${cursor.z}`);
      cursor.z++;
    }
    return keys;
  }

  clear():void {this.cells.clear();this.entries.clear();}
  getDiagnostics():object {return {entries:this.entries.size,buckets:this.cells.size,queries:this.queries,candidates:this.candidates};}
}
