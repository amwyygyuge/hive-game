import type { Pose } from '../contracts';

/** Reuses caller-owned output; angles take the shortest arc across ±π. */
export function interpolatePose(current:Pose & {previous:Readonly<Pose>},options:{alpha:number;output:Pose}):Pose {
  const {previous}=current,{alpha,output}=options;
  output.x=previous.x+(current.x-previous.x)*alpha;
  output.z=previous.z+(current.z-previous.z)*alpha;
  const delta=Math.atan2(Math.sin(current.angle-previous.angle),Math.cos(current.angle-previous.angle));
  output.angle=previous.angle+delta*alpha;
  return output;
}
