import type { Vec2 } from '../contracts';
import { direction } from './math';

const NAV={size:180,half:90,capacity:12,radiusQuantum:0.1,unreachable:-1} as const;
const OFFSETS=[{x:1,z:0},{x:-1,z:0},{x:0,z:1},{x:0,z:-1}] as const;
interface NavigationWorld {
  collision(point:Vec2,radius:number):number|null;
  canTraverse(from:Vec2,options:{to:Vec2;radius:number}):boolean;
  nearestFree(point:Vec2,radius:number):Vec2;
  readonly navigationRevision:number;
}
interface Field {cost:Int32Array;used:number}

export class NavigationService {
  private readonly fields=new Map<string,Field>();
  private readonly clearances=new Map<number,Uint8Array>();
  private readonly queue=new Int32Array(NAV.size*NAV.size);
  private revision=-1;
  private tick=0;
  private builds=0;
  private hits=0;

  constructor(private readonly world:NavigationWorld) {}

  steer(from:Vec2,options:{to:Vec2;radius:number}):Vec2 {
    if(this.world.canTraverse(from,options)) return direction(from,options.to);
    const costs=this.getField(options).cost;
    const start=this.index(from),best={cost:costs[start]??NAV.unreachable,point:from};
    for(const offset of OFFSETS) {
      const point={x:Math.floor(from.x)+0.5+offset.x,z:Math.floor(from.z)+0.5+offset.z};
      const cost=this.contains(point)?costs[this.index(point)]:NAV.unreachable;
      if(cost<0||!this.world.canTraverse(from,{to:point,radius:options.radius})) continue;
      if(best.cost<0||cost<best.cost) {best.cost=cost;best.point=point;}
    }
    // An unreachable goal may be behind a destructible door: approach it, never bypass collision.
    return direction(from,best.cost<0?options.to:best.point);
  }

  distance(from:Vec2,options:{to:Vec2;radius:number}):number {
    return this.getField(options).cost[this.index(from)]??NAV.unreachable;
  }

  trace(from:Vec2,options:{to:Vec2;radius:number}):Vec2[] {
    const costs=this.getField(options).cost,path:Vec2[]=[{...from}],cursor={cell:this.index(from)};
    const limit=NAV.size*2;
    while(costs[cursor.cell]>0&&path.length<limit) {
      const point=this.point(cursor.cell),best={cell:cursor.cell,cost:costs[cursor.cell]};
      for(const offset of OFFSETS) {
        const next={x:point.x+offset.x,z:point.z+offset.z},cell=this.index(next);
        if(this.contains(next)&&costs[cell]>=0&&costs[cell]<best.cost) {best.cell=cell;best.cost=costs[cell];}
      }
      if(best.cell===cursor.cell) break;
      cursor.cell=best.cell;path.push(this.point(cursor.cell));
    }
    return path;
  }

  private getField(options:{to:Vec2;radius:number}):Field {
    this.tick++;
    if(this.revision!==this.world.navigationRevision) {
      this.fields.clear();this.clearances.clear();this.revision=this.world.navigationRevision;
    }
    const radius=Math.ceil(options.radius/NAV.radiusQuantum)*NAV.radiusQuantum;
    const target=this.world.nearestFree(options.to,radius);
    const cell=this.index(target),key=`${cell}:${radius}`;
    const existing=this.fields.get(key);
    if(existing) {existing.used=this.tick;this.hits++;return existing;}
    this.evict();
    const field={cost:this.build({target:cell,radius}),used:this.tick};this.fields.set(key,field);return field;
  }

  private evict():void {
    if(this.fields.size<NAV.capacity) return;
    const oldest={key:'',used:Infinity};
    for(const [key,field] of this.fields) {if(field.used<oldest.used) {oldest.key=key;oldest.used=field.used;}}
    this.fields.delete(oldest.key);
  }

  private getClearance(radius:number):Uint8Array {
    const cached=this.clearances.get(radius);
    if(cached) return cached;
    const cells=new Uint8Array(NAV.size*NAV.size);
    for(const index of cells.keys()) {
      const point=this.point(index);
      cells[index]=this.world.collision(point,radius)===null?1:0;
    }
    this.clearances.set(radius,cells);return cells;
  }

  private build(options:{target:number;radius:number}):Int32Array {
    this.builds++;
    const cost=new Int32Array(NAV.size*NAV.size).fill(NAV.unreachable),clear=this.getClearance(options.radius);
    const cursor={head:0,tail:1};cost[options.target]=0;this.queue[0]=options.target;
    while(cursor.head<cursor.tail) {
      const current=this.queue[cursor.head++],point=this.point(current);
      for(const offset of OFFSETS) {
        const next={x:point.x+offset.x,z:point.z+offset.z},index=this.index(next);
        if(!this.contains(next)||!clear[index]||cost[index]!==NAV.unreachable) continue;
        cost[index]=cost[current]+1;this.queue[cursor.tail++]=index;
      }
    }
    return cost;
  }

  private contains(point:Vec2):boolean {return point.x>=-NAV.half&&point.x<NAV.half&&point.z>=-NAV.half&&point.z<NAV.half;}
  private index(point:Vec2):number {return (Math.floor(point.z)+NAV.half)*NAV.size+Math.floor(point.x)+NAV.half;}
  private point(index:number):Vec2 {return {x:index%NAV.size-NAV.half+0.5,z:Math.floor(index/NAV.size)-NAV.half+0.5};}
  getDiagnostics():object {return {fields:this.fields.size,clearanceClasses:this.clearances.size,builds:this.builds,hits:this.hits,revision:this.revision};}
}
