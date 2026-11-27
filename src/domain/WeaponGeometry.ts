import type { Pose, Vec2, WeaponId } from '../contracts';

export const PLAYER_ID=0;
export const WEAPON_MOUNT={right:0.3,height:1.05,forward:0.25} as const;
export const WEAPON_LENGTH:Record<WeaponId,number>={pistol:0.22,smg:0.85,shotgun:1.1,pulse:0.95,rocket:1.3};
export const WEAPON_KICK:Record<WeaponId,{impulse:number;returnSpeed:number;shake:number}>={
  pistol:{impulse:0.09,returnSpeed:18,shake:0.05},smg:{impulse:0.045,returnSpeed:25,shake:0.025},
  shotgun:{impulse:0.2,returnSpeed:12,shake:0.12},pulse:{impulse:0.07,returnSpeed:22,shake:0.04},
  rocket:{impulse:0.25,returnSpeed:8,shake:0.18},
};

export function getMuzzle(pose:Pose,weapon:WeaponId):Vec2 & {y:number} {
  const forward=WEAPON_MOUNT.forward+WEAPON_LENGTH[weapon];
  return {x:pose.x+Math.sin(pose.angle)*forward+Math.cos(pose.angle)*WEAPON_MOUNT.right,
    z:pose.z+Math.cos(pose.angle)*forward-Math.sin(pose.angle)*WEAPON_MOUNT.right,y:WEAPON_MOUNT.height};
}
