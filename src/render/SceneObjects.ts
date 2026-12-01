import { DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry, SphereGeometry, SpotLight } from 'three';
import type { GameSnapshot, HazardView, Vec2 } from '../contracts';
import { AssetLibrary, type ModelInstance } from './AssetLibrary';
import { MODEL } from './config';

const DOOR_PROBE_DISTANCE=0.9;
const PROP_WARNING={barrelRatio:0.5,scale:0.025,speed:12} as const;

const SIGNAL={battery:0xa7ee70,shop:0xf1ce8b,alarm:0xe95e4f} as const;
// HDR emissive near the bloom threshold: 1.8 pushed the battery core and gate beacon to clipped white.
const BATTERY_GLOW={available:1.15,idle:0.04} as const;
const SIGNAL_LIGHT={shopIntensity:16,gateIntensity:8,distance:9,angle:1.05,penumbra:0.55,decay:1.4,height:3.2} as const;
const POOL_COLORS:Record<HazardView['kind'],number>={acid:0x8fc63b,fire:0xec6d29,slime:0x477564,water:0x2c4f52,warning:0xed6744};
interface Item {group:Group;model:ModelInstance|null}

export class SceneObjects {
  readonly group=new Group();
  private readonly items=new Map<number,Item>();
  private readonly hazards=new Map<number,Mesh>();
  private readonly pickupGeometry=new SphereGeometry(0.13,6,4);
  private readonly decorations:ModelInstance[]=[];
  private readonly usedItems=new Set<number>();
  private readonly usedHazards=new Set<number>();
  private readonly pickupMaterials={coin:new MeshBasicMaterial({color:0xe8c778}),ammo:new MeshBasicMaterial({color:0xa2dce6}),health:new MeshBasicMaterial({color:0xe68f83})};

  constructor(private readonly assets:AssetLibrary,snapshot:GameSnapshot) {
    // Downward spots: a point light here leaked onto wall tops and through partitions, reading as light inside solid rock.
    for(const landmark of [{point:snapshot.world.shop,color:SIGNAL.shop,intensity:SIGNAL_LIGHT.shopIntensity},{point:snapshot.world.gate,color:SIGNAL.battery,intensity:SIGNAL_LIGHT.gateIntensity}] as const) {
      const light=new SpotLight(landmark.color,landmark.intensity,SIGNAL_LIGHT.distance,SIGNAL_LIGHT.angle,SIGNAL_LIGHT.penumbra,SIGNAL_LIGHT.decay);
      light.position.set(landmark.point.x,SIGNAL_LIGHT.height,landmark.point.z);light.target.position.set(landmark.point.x,0,landmark.point.z);
      this.group.add(light,light.target);
    }
    for(const decoration of snapshot.world.decorations) {
      if(decoration.model===MODEL.shop) continue;
      const model=assets.create(decoration.model);model.root.position.set(decoration.x,0,decoration.z);model.root.rotation.y=decoration.angle;model.root.scale.multiplyScalar(decoration.scale);
      this.decorations.push(model);
      model.root.userData.isDecoration=true;
      this.group.add(model.root);
    }
  }

  update(snapshot:GameSnapshot,isVisible:(point:Vec2)=>boolean):void {
    const used=this.usedItems;used.clear();
    for(const battery of snapshot.batteries) {
      used.add(battery.id);
      const item=this.obtain(battery.id,MODEL.battery);
      item.group.visible=!battery.isCollected&&isVisible(battery);item.group.position.set(battery.x,0,battery.z);item.group.scale.setScalar(0.5);
      item.model?.materials.forEach(material=>{material.emissive.set(battery.isAvailable?SIGNAL.battery:0x384d30);material.emissiveIntensity=battery.isAvailable?BATTERY_GLOW.available:BATTERY_GLOW.idle;});
    }
    for(const prop of snapshot.props) {
      used.add(prop.id);const item=this.obtain(prop.id,MODEL[prop.kind]);
      item.group.position.set(prop.x,0,prop.z);
      // A closed door's footprint blocks the masking ray, so probe in front of its face toward the player instead.
      item.group.visible=prop.hp>0&&(prop.kind==='door'?this.isDoorInSight(prop,snapshot.player,isVisible):isVisible(prop));
      item.group.rotation.y=prop.kind==='door'?(prop.isActive?0:Math.PI/2):prop.angle;
      if(prop.kind==='door') item.group.scale.set(2.8,1,1);
      else if(prop.kind==='barrel') item.group.scale.setScalar(prop.hp<=prop.maxHp*PROP_WARNING.barrelRatio?1+Math.sin(snapshot.elapsed*PROP_WARNING.speed)*PROP_WARNING.scale:1);
    }
    for(const pickup of snapshot.pickups) {
      used.add(pickup.id);const item=this.obtain(pickup.id,null,pickup.kind);
      item.group.visible=isVisible(pickup);
      item.group.position.set(pickup.x,0.35+Math.sin(snapshot.elapsed*4+pickup.id)*0.1,pickup.z);
    }
    for(const [id,item] of this.items) {
      if(used.has(id)) continue;
      item.model?.dispose();item.group.removeFromParent();this.items.delete(id);
    }
    for(const decoration of this.decorations) decoration.root.visible=isVisible(decoration.root.position);
    this.updateHazards(snapshot,isVisible);
  }

  /** Doors sit inside the wall line; the ray that reaches the player crosses their own footprint. */
  private isDoorInSight(prop:Vec2,player:Vec2,isVisible:(point:Vec2)=>boolean):boolean {
    const dx=player.x-prop.x,dz=player.z-prop.z;
    const length=Math.hypot(dx,dz)||1;
    return isVisible({x:prop.x+(dx/length)*DOOR_PROBE_DISTANCE,z:prop.z+(dz/length)*DOOR_PROBE_DISTANCE});
  }

  private obtain(id:number,modelName:string|null,kind:'coin'|'ammo'|'health'='coin'):Item {
    const existing=this.items.get(id);
    if(existing) return existing;
    const group=new Group(),model=modelName?this.assets.create(modelName):null;
    if(model) group.add(model.root);
    else group.add(new Mesh(this.pickupGeometry,this.pickupMaterials[kind]));
    const item={group,model};this.items.set(id,item);this.group.add(group);return item;
  }

  private updateHazards(snapshot:GameSnapshot,isVisible:(point:Vec2)=>boolean):void {
    const used=this.usedHazards;used.clear();
    for(const hazard of snapshot.hazards) {
      used.add(hazard.id);
      const mesh=this.obtainHazard(hazard);
      mesh.visible=isVisible(hazard);
      mesh.position.set(hazard.x,0.07,hazard.z);mesh.scale.set(hazard.radius,hazard.radius,1);
      const material=mesh.material as MeshBasicMaterial;
      material.color.set(POOL_COLORS[hazard.kind]);
      material.opacity=hazard.kind==='warning'?0.35+Math.sin(snapshot.time.worldElapsed*16)*0.2:hazard.kind==='water'?0.26:0.35;
    }
    for(const [id,mesh] of this.hazards) {
      if(used.has(id)) continue;
      mesh.removeFromParent();(mesh.material as MeshBasicMaterial).dispose();mesh.geometry.dispose();this.hazards.delete(id);
    }
  }

  private obtainHazard(hazard:HazardView):Mesh {
    const existing=this.hazards.get(hazard.id);
    if(existing) return existing;
    const geometry=new RingGeometry(hazard.kind==='warning'?0.85:0,1,32);
    const mesh=new Mesh(geometry,new MeshBasicMaterial({color:POOL_COLORS[hazard.kind],transparent:true,opacity:0.4,depthWrite:false,side:DoubleSide}));
    mesh.rotation.x=-Math.PI/2;this.hazards.set(hazard.id,mesh);this.group.add(mesh);return mesh;
  }

  reset():void {
    for(const item of this.items.values()) {item.model?.dispose();item.group.removeFromParent();}
    for(const mesh of this.hazards.values()) {mesh.removeFromParent();mesh.geometry.dispose();(mesh.material as MeshBasicMaterial).dispose();}
    this.items.clear();this.hazards.clear();this.usedItems.clear();this.usedHazards.clear();
  }

  dispose():void {
    this.reset();
    for(const model of this.decorations) model.dispose();
    this.pickupGeometry.dispose();Object.values(this.pickupMaterials).forEach(material=>material.dispose());
    this.group.removeFromParent();
  }
}
