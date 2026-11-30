import { Color, type SpotLight, Vector3 } from 'three';

/** Per-frame spotlight state shared by the shaders that reconstruct the flashlight cone (fog, dust). */
export interface SpotLightState {
  readonly position: Vector3;
  readonly direction: Vector3;
  readonly color: Color;
  intensity: number;
  distance: number;
  cosInner: number;
  cosOuter: number;
  decay: number;
}

/**
 * Reads a pinned spotlight (flashlight) once per frame. The volumetric pass and the dust field both consume this,
 * so the cone math lives in one GLSL function and one CPU sampler instead of drifting apart.
 */
export class SpotLightSampler {
  readonly state: SpotLightState = {
    position: new Vector3(),
    direction: new Vector3(0, 0, -1),
    color: new Color(1, 1, 1),
    intensity: 0,
    distance: 1,
    cosInner: 0,
    cosOuter: -1,
    decay: 1,
  };
  private readonly target = new Vector3();

  update(spot: SpotLight): SpotLightState {
    spot.getWorldPosition(this.state.position);
    spot.target.getWorldPosition(this.target);
    this.state.direction.subVectors(this.target, this.state.position);
    if (this.state.direction.lengthSq() < 1e-6) this.state.direction.set(0, 0, -1);
    else this.state.direction.normalize();
    this.state.color.copy(spot.color);
    this.state.intensity = spot.intensity;
    this.state.distance = spot.distance;
    this.state.cosInner = Math.cos(spot.angle * (1 - spot.penumbra));
    this.state.cosOuter = Math.cos(spot.angle);
    this.state.decay = spot.decay;
    return this.state;
  }
}

export const SPOT_ATTENUATION_GLSL = `float spotAttenuation(vec3 point, vec3 position, vec3 direction, float intensity, float distance, float decay, float cosInner, float cosOuter) {
  vec3 toLight = position - point;
  float lightDistance = max(length(toLight), 0.001);
  float cone = smoothstep(cosOuter, cosInner, dot(toLight / lightDistance, direction));
  float window = max(0.0, 1.0 - pow(lightDistance / distance, 4.0));
  return intensity / max(pow(lightDistance, decay), 0.01) * window * window * cone;
}`;

export const POINT_ATTENUATION_GLSL = `float pointAttenuation(vec3 point, vec3 center, float intensity, float falloff) {
  vec3 delta = center - point;
  return intensity / (1.0 + max(dot(delta, delta), 0.01) * falloff);
}`;
