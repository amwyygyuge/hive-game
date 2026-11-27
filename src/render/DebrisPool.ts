import { BoxGeometry, Color, Euler, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import type { GameEvent } from '../contracts';

const DEBRIS={capacity:160,gravity:9.8,floor:0.06,bounce:0.35,shellLife:5,fragmentLife:3} as const;
interface Body {life:number;x:number;y:number;z:number;vx:number;vy:number;vz:number;spin:number;angle:number;size:number;isShell:boolean}

export class DebrisPool {
  readonly group=new Group();
  private readonly mesh=new InstancedMesh(new BoxGeometry(1,1,1),new MeshStandardMaterial({roughness:0.65,metalness:0.55}),DEBRIS.capacity);
  private readonly bodies:Body[]=Array.from({length:DEBRIS.capacity},()=>({life:0,x:0,y:0,z:0,vx:0,vy:0,vz:0,spin:0,angle:0,size:0,isShell:true}));
  private readonly matrix=new Matrix4();private readonly position=new Vector3();private readonly scale=new Vector3();
  private readonly quaternion=new Quaternion();private readonly euler=new Euler();private readonly color=new Color();
  private cursor=0;
  constructor() {this.mesh.frustumCulled=false;this.group.add(this.mesh);this.reset();}

  consume(event:GameEvent):void {
    const isShell=event.type==='shot'&&event.weapon!=='rocket';
    if(!isShell&&event.type!=='sever') return;
    const count=isShell?1:7;
    for(const index of Array.from({length:count},(_,i)=>i)) {
      const slot=this.cursor++%DEBRIS.capacity,body=this.bodies[slot];
      const angle=(event.angle??0)+Math.PI/2+index*2.4;
      Object.assign(body,{life:isShell?DEBRIS.shellLife:DEBRIS.fragmentLife,x:event.x,y:1,z:event.z,vx:Math.sin(angle)*2,vy:2.3,vz:Math.cos(angle)*2,spin:7+index,angle:0,size:isShell?0.08:0.12,isShell});
      this.color.set(isShell?0xc9a36b:0x655341);this.mesh.setColorAt(slot,this.color);
    }
    if(this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate=true;
  }

  update(dt:number):void {
    for(const [index,body] of this.bodies.entries()) {
      body.life=Math.max(0,body.life-dt);
      if(body.life===0) {this.scale.setScalar(0);this.matrix.makeScale(0,0,0);this.mesh.setMatrixAt(index,this.matrix);continue;}
      body.vy-=DEBRIS.gravity*dt;body.x+=body.vx*dt;body.y+=body.vy*dt;body.z+=body.vz*dt;body.angle+=body.spin*dt;
      if(body.y<DEBRIS.floor) {body.y=DEBRIS.floor;body.vy=Math.abs(body.vy)*DEBRIS.bounce;body.vx*=0.6;body.vz*=0.6;body.spin*=0.5;}
      this.position.set(body.x,body.y,body.z);this.scale.set(body.size,body.size*(body.isShell?0.4:0.7),body.size*(body.isShell?1.8:1));
      this.quaternion.setFromEuler(this.euler.set(body.angle,body.angle*0.7,0));this.matrix.compose(this.position,this.quaternion,this.scale);this.mesh.setMatrixAt(index,this.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate=true;
  }
  reset():void {for(const body of this.bodies) body.life=0;this.update(0);}
  get activeCount():number {return this.bodies.reduce((sum,body)=>sum+Number(body.life>0),0);}
  dispose():void {this.mesh.dispose();this.mesh.geometry.dispose();(this.mesh.material as MeshStandardMaterial).dispose();this.group.removeFromParent();}
}
