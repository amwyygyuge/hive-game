import { Object3D, Quaternion, Vector3 } from 'three';

const IK={minimumDistance:0.001,extension:0.995} as const;

/** Two-bone arm posing after the authored locomotion clip; weapon origin remains authoritative. */
export class ArmAim {
  private readonly shoulder=new Vector3();private readonly elbow=new Vector3();private readonly hand=new Vector3();
  private readonly direction=new Vector3();private readonly bend=new Vector3();private readonly goal=new Vector3();
  private readonly oldDirection=new Vector3();private readonly newDirection=new Vector3();
  private readonly parentRotation=new Quaternion();private readonly delta=new Quaternion();private readonly inverse=new Quaternion();

  solve(root:Object3D,options:{side:'Left'|'Right';target:Vector3;bend:Vector3}):void {
    const upper=root.getObjectByName(`${options.side}Arm`),lower=root.getObjectByName(`${options.side}ForeArm`),hand=root.getObjectByName(`${options.side}Hand`);
    if(!upper||!lower||!hand) return;
    root.updateWorldMatrix(true,true);upper.getWorldPosition(this.shoulder);lower.getWorldPosition(this.elbow);hand.getWorldPosition(this.hand);
    const first=this.shoulder.distanceTo(this.elbow),second=this.elbow.distanceTo(this.hand);
    const length=Math.max(IK.minimumDistance,Math.min(this.shoulder.distanceTo(options.target),(first+second)*IK.extension));
    this.direction.subVectors(options.target,this.shoulder).normalize();
    this.bend.copy(options.bend).addScaledVector(this.direction,-options.bend.dot(this.direction)).normalize();
    const along=(first*first-second*second+length*length)/(2*length),height=Math.sqrt(Math.max(0,first*first-along*along));
    this.goal.copy(this.shoulder).addScaledVector(this.direction,along).addScaledVector(this.bend,height);
    this.pointBone(upper,{child:lower,target:this.goal});this.pointBone(lower,{child:hand,target:options.target});
  }

  private pointBone(bone:Object3D,options:{child:Object3D;target:Vector3}):void {
    bone.getWorldPosition(this.shoulder);options.child.getWorldPosition(this.hand);
    this.oldDirection.subVectors(this.hand,this.shoulder).normalize();this.newDirection.subVectors(options.target,this.shoulder).normalize();
    this.delta.setFromUnitVectors(this.oldDirection,this.newDirection);
    bone.parent?.getWorldQuaternion(this.parentRotation);this.inverse.copy(this.parentRotation).invert();
    this.delta.premultiply(this.inverse).multiply(this.parentRotation);bone.quaternion.premultiply(this.delta);bone.updateWorldMatrix(true,true);
  }
}
