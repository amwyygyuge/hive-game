import { Color, type MeshStandardMaterial, type Texture, Vector2, Vector3 } from 'three';

export interface ActorFxUniforms {
  flashColor: { value: Color };
  flashStrength: { value: number };
  rimColor: { value: Color };
  rimStrength: { value: number };
  tint: { value: Color };
}

const VERTEX_INJECT = `#include <common>\nvarying vec3 vFxNormal;\nvarying vec3 vFxView;`;
const VERTEX_MAIN_INJECT = `#include <project_vertex>\nvFxNormal = normalize(normalMatrix * objectNormal);\nvFxView = normalize(-mvPosition.xyz);`;
const FRAGMENT_INJECT = `#include <common>
varying vec3 vFxNormal;
varying vec3 vFxView;
uniform vec3 fxFlashColor;
uniform float fxFlashStrength;
uniform vec3 fxRimColor;
uniform float fxRimStrength;
uniform vec3 fxTint;`;
const FRAGMENT_MAIN_INJECT = `#include <dithering_fragment>
float fxRim = pow(1.0 - max(dot(normalize(vFxNormal), normalize(vFxView)), 0.0), 2.2);
gl_FragColor.rgb = mix(gl_FragColor.rgb * fxTint, fxFlashColor, fxFlashStrength);
gl_FragColor.rgb += fxRimColor * fxRim * fxRimStrength;`;

/** Patches a cloned material with per-actor hit-flash and night-vision rim outline, applied after skinning/lighting. */
export function applyActorFx(material: MeshStandardMaterial): ActorFxUniforms {
  const uniforms: ActorFxUniforms = {
    flashColor: { value: new Color(0xffffff) }, flashStrength: { value: 0 },
    rimColor: { value: new Color(0x3bf7c0) }, rimStrength: { value: 0 },
    tint: { value: new Color(0xffffff) },
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fxFlashColor = uniforms.flashColor;
    shader.uniforms.fxFlashStrength = uniforms.flashStrength;
    shader.uniforms.fxRimColor = uniforms.rimColor;
    shader.uniforms.fxRimStrength = uniforms.rimStrength;
    shader.uniforms.fxTint = uniforms.tint;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_INJECT).replace('#include <project_vertex>', VERTEX_MAIN_INJECT);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', FRAGMENT_INJECT).replace('#include <dithering_fragment>', FRAGMENT_MAIN_INJECT);
  };
  material.customProgramCacheKey = () => 'actor-fx';
  material.needsUpdate = true;
  return uniforms;
}

// Shared with the wall patch so both surfaces flicker identically instead of drifting apart.
const LAMP_GLSL_COMMON = `uniform sampler2D lampMap;
uniform vec2 lampMapMin;
uniform vec2 lampMapSize;
uniform float lampTime;
uniform float lampFlickerStrength;
vec3 lampPool(vec2 uv, float heightFade) {
  float flicker = 1.0 - lampFlickerStrength * (0.5 + 0.5 * sin(uv.x * 37.0 + lampTime * 11.0) * sin(uv.y * 29.0 - lampTime * 8.0));
  return texture2D(lampMap, uv).rgb * flicker * heightFade;
}`;

const WALL_VERTEX_INJECT = `#include <common>
varying vec3 vWallWorld;
varying vec3 vWallNormal;`;
const WALL_VERTEX_MAIN_INJECT = `#include <worldpos_vertex>
vec4 wallVertex = vec4(transformed, 1.0);
vec3 wallNormal = objectNormal;
#ifdef USE_INSTANCING
wallVertex = instanceMatrix * wallVertex;
wallNormal = mat3(instanceMatrix) * wallNormal;
#endif
vWallWorld = (modelMatrix * wallVertex).xyz;
vWallNormal = normalize(mat3(modelMatrix) * wallNormal);`;
const WALL_FRAGMENT_INJECT = `#include <common>
varying vec3 vWallWorld;
varying vec3 vWallNormal;
uniform vec3 wallPlayer;
uniform vec3 wallCamera;
uniform float wallCutHeight;
uniform float wallTextureScale;
${LAMP_GLSL_COMMON}`;
// Per-wall scale stretches BoxGeometry UVs; project by world position instead and blend the three axes.
// Upward faces are the tops of solid rock: flatten them to near-black so they never read as walkable tiled floor.
const WALL_MAP_INJECT = `#ifdef USE_MAP

vec3 wallWeights = pow(abs(normalize(vWallNormal)), vec3(4.0));
wallWeights /= max(dot(wallWeights, vec3(1.0)), 0.0001);
vec3 wallColor = texture2D(map, vWallWorld.zy * wallTextureScale).rgb * wallWeights.x
  + texture2D(map, vWallWorld.xz * wallTextureScale).rgb * wallWeights.y
  + texture2D(map, vWallWorld.xy * wallTextureScale).rgb * wallWeights.z;
float wallRockTop = smoothstep(0.6, 0.95, normalize(vWallNormal).y);
diffuseColor.rgb *= wallColor * mix(1.0, WALL_ROCK_TOP_DARKEN, wallRockTop);
#endif`;
const WALL_ROCK_TOP_DARKEN = '0.0';
const WALL_CUTAWAY_INJECT = `#include <dithering_fragment>
vec2 toPlayer = wallPlayer.xz - wallCamera.xz;
float along = dot(vWallWorld.xz - wallCamera.xz, normalize(toPlayer));
float playerAlong = length(toPlayer);
float lateral = abs(dot(vWallWorld.xz - wallCamera.xz, normalize(vec2(-toPlayer.y, toPlayer.x))));
bool inCorridor = along > 0.6 && along < playerAlong + 1.2 && lateral < 2.2;
if (inCorridor && vWallWorld.y > wallCutHeight) discard;`;

export interface LampLightmapUniforms {
  map: { value: Texture };
  min: { value: Vector2 };
  size: { value: Vector2 };
  time: { value: number };
  flicker: { value: number };
}

const LAMP_VERTEX_INJECT = `#include <common>
varying vec2 vLampUv;
uniform vec2 lampMapMin;
uniform vec2 lampMapSize;`;
const LAMP_FRAGMENT_INJECT = `#include <common>
varying vec2 vLampUv;
${LAMP_GLSL_COMMON}`;
// Alpha is the walkable mask: the floor only exists inside rooms, so solid rock shows nothing through a cut wall.
const LAMP_LIGHT_INJECT = `#include <lights_fragment_end>
vec4 lampSample = texture2D(lampMap, vLampUv);
if (lampSample.a < 0.5) discard;
reflectedLight.indirectDiffuse += lampPool(vLampUv, 1.0) * BRDF_Lambert(diffuseColor.rgb);`;
const FLOOR_VERTEX_MAIN_INJECT = `#include <begin_vertex>
vec4 lampWorld = modelMatrix * vec4(transformed, 1.0);
vLampUv = (lampWorld.xz - lampMapMin) / lampMapSize;`;
// Sample in front of the face (along its outward normal) instead of at its own XZ, which sits in the occluded footprint.
// Upward faces are the tops of solid rock; they must never pick up room light.
const WALL_LAMP_LIGHT_INJECT = `#include <lights_fragment_end>
vec3 wallLampNormal = normalize(vWallNormal);
float wallHeightFade = mix(1.0, WALL_LAMP_BASE_FADE, clamp(vWallWorld.y / WALL_LAMP_HEIGHT, 0.0, 1.0));
float wallUpFace = smoothstep(0.6, 0.95, wallLampNormal.y);
vec2 wallLampUv = (vWallWorld.xz + wallLampNormal.xz * WALL_LAMP_OFFSET - lampMapMin) / lampMapSize;
reflectedLight.indirectDiffuse += lampPool(wallLampUv, wallHeightFade * (1.0 - wallUpFace)) * BRDF_Lambert(diffuseColor.rgb);`;
const WALL_LAMP_HEIGHT = '3.0';
const WALL_LAMP_BASE_FADE = '0.35';
const WALL_LAMP_OFFSET = '0.75';

export interface WallFxUniforms {
  player: { value: Vector3 };
  camera: { value: Vector3 };
  cutHeight: { value: number };
  textureScale: { value: number };
}

/** Adds the baked lamp pools to the shared floor material, sampled by world XZ through the lightmap bounds. */
export function applyFloorLampLightmap(material: MeshStandardMaterial, lamp: LampLightmapUniforms): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lampMap = lamp.map;
    shader.uniforms.lampMapMin = lamp.min;
    shader.uniforms.lampMapSize = lamp.size;
    shader.uniforms.lampTime = lamp.time;
    shader.uniforms.lampFlickerStrength = lamp.flicker;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', LAMP_VERTEX_INJECT)
      .replace('#include <begin_vertex>', FLOOR_VERTEX_MAIN_INJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', LAMP_FRAGMENT_INJECT)
      .replace('#include <lights_fragment_end>', LAMP_LIGHT_INJECT);
  };
  material.customProgramCacheKey = () => 'floor-lamp-lightmap';
  material.needsUpdate = true;
}

/**
 * Shared wall material patch: world-space triplanar albedo (removes per-wall UV stretch) plus the camera-to-player
 * cutaway that keeps the player readable in the oblique view without hiding occluded enemies elsewhere.
 */
export function applyWallMaterial(material: MeshStandardMaterial, options: { cutHeight: number; textureScale: number; lamp: LampLightmapUniforms }): WallFxUniforms {
  const uniforms: WallFxUniforms = {
    player: { value: new Vector3() },
    camera: { value: new Vector3() },
    cutHeight: { value: options.cutHeight },
    textureScale: { value: options.textureScale },
  };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wallPlayer = uniforms.player;
    shader.uniforms.wallCamera = uniforms.camera;
    shader.uniforms.wallCutHeight = uniforms.cutHeight;
    shader.uniforms.wallTextureScale = uniforms.textureScale;
    shader.uniforms.lampMap = options.lamp.map;
    shader.uniforms.lampMapMin = options.lamp.min;
    shader.uniforms.lampMapSize = options.lamp.size;
    shader.uniforms.lampTime = options.lamp.time;
    shader.uniforms.lampFlickerStrength = options.lamp.flicker;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', WALL_VERTEX_INJECT).replace('#include <worldpos_vertex>', WALL_VERTEX_MAIN_INJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', WALL_FRAGMENT_INJECT)
      .replace('#include <map_fragment>', WALL_MAP_INJECT.replace('WALL_ROCK_TOP_DARKEN', WALL_ROCK_TOP_DARKEN))
      .replace('#include <lights_fragment_end>', WALL_LAMP_LIGHT_INJECT.replace('WALL_LAMP_HEIGHT', WALL_LAMP_HEIGHT).replace('WALL_LAMP_BASE_FADE', WALL_LAMP_BASE_FADE).replace('WALL_LAMP_OFFSET', WALL_LAMP_OFFSET))
      .replace('#include <dithering_fragment>', WALL_CUTAWAY_INJECT);
  };
  material.customProgramCacheKey = () => 'wall-triplanar-cutaway';
  material.needsUpdate = true;
  return uniforms;
}
