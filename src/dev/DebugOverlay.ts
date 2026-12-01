import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Scene } from 'three';
import type { GameEvent, GameSnapshot, Vec2 } from '../contracts';
import { getMuzzle } from '../domain/WeaponGeometry';

import { WEAPONS } from '../domain/config';
const DEBUG={maxVertices:12000,segments:24,height:0.12} as const;

export class DebugOverlay {
  readonly group=new Group();
  private readonly positions=new Float32Array(DEBUG.maxVertices*3);
  private readonly geometry=new BufferGeometry();
  private readonly material=new LineBasicMaterial({color:0x6ee7bd,depthTest:false,transparent:true,opacity:0.7});
  private cursor=0;
  private readonly lastHits:GameEvent[]=[];
  private paths:{id:number;points:Vec2[]}[]=[];
  private pathTick=-1;

  constructor(scene:Scene,private readonly getPaths:()=>{id:number;points:Vec2[]}[]) {
    this.geometry.setAttribute('position',new BufferAttribute(this.positions,3));
    const lines=new LineSegments(this.geometry,this.material);lines.frustumCulled=false;lines.renderOrder=100;this.group.add(lines);scene.add(this.group);
    this.group.visible=false;
  }
  toggle():void {this.group.visible=!this.group.visible;}
  record(events:readonly GameEvent[]):void {
    for(const event of events) {if(event.type==='hit') this.lastHits.push(event);}
    const retained=12;
    if(this.lastHits.length>retained) this.lastHits.splice(0,this.lastHits.length-retained);
  }
  update(snapshot:GameSnapshot):void {
    if(!this.group.visible) return;
    this.cursor=0;
    this.circle(snapshot.player,0.4);
    const muzzle=getMuzzle(snapshot.player,snapshot.player.weapon);this.circle(muzzle,0.12);
    this.line(snapshot.player,muzzle);
    this.circle(snapshot.player,WEAPONS[snapshot.player.weapon].noise*(snapshot.player.silenced?0.2:1));
    for(const solid of snapshot.world.solids) this.box(solid);
    for(const prop of snapshot.props) {if(prop.kind==='door'&&prop.isActive) this.box({...prop,width:5.6,depth:0.6});}
    for(const enemy of snapshot.enemies) {
      if(enemy.isDead||Math.hypot(enemy.x-snapshot.player.x,enemy.z-snapshot.player.z)>25) continue;
      this.circle(enemy,enemy.radius);this.line(enemy,enemy.target);
    }
    if(this.pathTick<0||Math.abs(snapshot.time.tick-this.pathTick)>12) {this.paths=this.getPaths();this.pathTick=snapshot.time.tick;}
    for(const path of this.paths) for(const [index,point] of path.points.entries()) {if(index>0) this.line(path.points[index-1],point);}
    for(const hit of this.lastHits) this.circle(hit,0.2);
    this.geometry.setDrawRange(0,this.cursor/3);this.geometry.attributes.position.needsUpdate=true;
  }
  private box(box:Vec2 & {width:number;depth:number}):void {
    const points=[{x:box.x-box.width/2,z:box.z-box.depth/2},{x:box.x+box.width/2,z:box.z-box.depth/2},{x:box.x+box.width/2,z:box.z+box.depth/2},{x:box.x-box.width/2,z:box.z+box.depth/2}];
    for(const [index,point] of points.entries()) this.line(point,points[(index+1)%points.length]);
  }
  private circle(center:Vec2,radius:number):void {
    for(const index of Array.from({length:DEBUG.segments},(_,i)=>i)) {
      const angle=index*Math.PI*2/DEBUG.segments,next=(index+1)*Math.PI*2/DEBUG.segments;
      this.line({x:center.x+Math.sin(angle)*radius,z:center.z+Math.cos(angle)*radius},{x:center.x+Math.sin(next)*radius,z:center.z+Math.cos(next)*radius});
    }
  }
  private line(a:Vec2,b:Vec2):void {
    if(this.cursor+6>this.positions.length) return;
    this.positions.set([a.x,DEBUG.height,a.z,b.x,DEBUG.height,b.z],this.cursor);this.cursor+=6;
  }
  dispose():void {this.geometry.dispose();this.material.dispose();this.group.removeFromParent();}
}
