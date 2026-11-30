import { Color, type Material, type MeshStandardMaterial, type Texture, Vector2, Vector3 } from 'three';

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
// Player visibility is a world-XZ mask, so surfaces behind the player's line of sight lose every light source.
const VISIBILITY_GLSL = `uniform sampler2D visibilityMap;
float playerVisibility(vec2 uv) { return texture2D(visibilityMap, uv).r; }`;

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
uniform sampler2D macroMap;
${LAMP_GLSL_COMMON}
${VISIBILITY_GLSL}`;
// Per-wall scale stretches BoxGeometry UVs; project by world position instead and blend the three axes.
// The map-wide macro breaks the 4 m tile repeat on both wall faces and rock tops.
const WALL_MAP_INJECT = `#ifdef USE_MAP

vec3 wallWeights = pow(abs(normalize(vWallNormal)), vec3(4.0));
wallWeights /= max(dot(wallWeights, vec3(1.0)), 0.0001);
vec3 wallColor = texture2D(map, vWallWorld.zy * wallTextureScale).rgb * wallWeights.x
  + texture2D(map, vWallWorld.xz * wallTextureScale).rgb * wallWeights.y
  + texture2D(map, vWallWorld.xy * wallTextureScale).rgb * wallWeights.z;
vec2 wallMacroUv = clamp((vWallWorld.xz - lampMapMin) / lampMapSize, 0.0, 1.0);
float wallMacro = texture2D(macroMap, wallMacroUv).r;
float wallRockTop = smoothstep(0.6, 0.95, normalize(vWallNormal).y);
diffuseColor.rgb *= wallColor * mix(WALL_MACRO_MIN, WALL_MACRO_MAX, wallMacro) * mix(1.0, WALL_ROCK_TOP_DARKEN, wallRockTop);
#endif`;
// Rock tops must never out-read the tiled floor (they are solid, unwalkable), but a pure black top next to a
// lamp-lit floor reads as a hole between two black bars. Keep the rock albedo at a dim fraction and drop the
// lamp pool there instead; the hemisphere light still gives the slab a visible stone face.
const WALL_ROCK_TOP_DARKEN = '0.42';
const WALL_MACRO_MIN = '0.76';
const WALL_MACRO_MAX = '1.04';
const WALL_CUTAWAY_INJECT = `#include <dithering_fragment>
vec2 toPlayer = wallPlayer.xz - wallCamera.xz;
float along = dot(vWallWorld.xz - wallCamera.xz, normalize(toPlayer));
float playerAlong = length(toPlayer);
float lateral = abs(dot(vWallWorld.xz - wallCamera.xz, normalize(vec2(-toPlayer.y, toPlayer.x))));
bool inCorridor = along > 0.6 && along < playerAlong + 1.2 && lateral < 2.2;
if (inCorridor && vWallWorld.y > wallCutHeight) discard;
`;

export interface LampLightmapUniforms {
  map: { value: Texture };
  min: { value: Vector2 };
  size: { value: Vector2 };
  time: { value: number };
  flicker: { value: number };
}
export interface VisibilityUniforms { map: { value: Texture } }

const LAMP_VERTEX_INJECT = `#include <common>
varying vec2 vLampUv;
uniform vec2 lampMapMin;
uniform vec2 lampMapSize;`;
const LAMP_FRAGMENT_INJECT = `#include <common>
varying vec2 vLampUv;
uniform sampler2D macroMap;
${LAMP_GLSL_COMMON}
${VISIBILITY_GLSL}`;
// Display-space albedo and roughness response to the map-wide grime/wetness channels. Wet patches catch the flashlight
// specular; the macro UV spans the whole map, so it cannot repeat with the 4 m tile texture.
const FLOOR_MACRO_ALBEDO_MIN = '0.66';
const FLOOR_MACRO_ALBEDO_MAX = '1.06';
const FLOOR_MACRO_WET_DARKEN = '0.78';
const FLOOR_MACRO_WET_ROUGHNESS = '0.38';
const FLOOR_MAP_INJECT = `#include <map_fragment>
vec4 floorMacroSample = texture2D(macroMap, vLampUv);
diffuseColor.rgb *= mix(${FLOOR_MACRO_ALBEDO_MIN}, ${FLOOR_MACRO_ALBEDO_MAX}, floorMacroSample.r) * mix(1.0, ${FLOOR_MACRO_WET_DARKEN}, floorMacroSample.g);`;
const FLOOR_ROUGHNESS_INJECT = `#include <roughnessmap_fragment>
roughnessFactor *= mix(1.0, ${FLOOR_MACRO_WET_ROUGHNESS}, floorMacroSample.g);`;
// Alpha is the walkable mask: the floor only exists inside rooms, so solid rock shows nothing through a cut wall.
const LAMP_LIGHT_INJECT = `#include <lights_fragment_end>
vec4 lampSample = texture2D(lampMap, vLampUv);
if (lampSample.a < 0.5) discard;
float playerVis = playerVisibility(vLampUv);
reflectedLight.directDiffuse *= playerVis;
reflectedLight.indirectDiffuse *= playerVis;
reflectedLight.directSpecular *= playerVis;
reflectedLight.indirectSpecular *= playerVis;
reflectedLight.indirectDiffuse += lampPool(vLampUv, 1.0) * playerVis * BRDF_Lambert(diffuseColor.rgb);`;
const FLOOR_VERTEX_MAIN_INJECT = `#include <begin_vertex>
vec4 lampWorld = modelMatrix * vec4(transformed, 1.0);
vLampUv = (lampWorld.xz - lampMapMin) / lampMapSize;`;
// Sample in front of the face (along its outward normal) instead of at its own XZ, which sits in the occluded footprint.
// Upward faces are solid rock: a fraction of the room pool keeps them readable as stone, never as lit floor.
const WALL_LAMP_LIGHT_INJECT = `#include <lights_fragment_end>
vec3 wallLampNormal = normalize(vWallNormal);
float wallHeightFade = mix(1.0, WALL_LAMP_BASE_FADE, clamp(vWallWorld.y / WALL_LAMP_HEIGHT, 0.0, 1.0));
float wallUpFace = smoothstep(0.6, 0.95, wallLampNormal.y);
vec2 wallLampUv = (vWallWorld.xz + wallLampNormal.xz * WALL_LAMP_OFFSET - lampMapMin) / lampMapSize;
float wallVis = playerVisibility(wallLampUv);
// The player's 2D sight sits inside the room, so the outward-sampled XZ of every camera-facing wall face lands
// behind that wall and reads invisible. Shading those black paints the flanks of the cutaway window as voids.
vec2 wallVisAxis = wallPlayer.xz - wallCamera.xz;
float wallVisAlong = dot(vWallWorld.xz - wallCamera.xz, normalize(wallVisAxis));
float wallCameraSide = step(0.6, wallVisAlong) * step(wallVisAlong, length(wallVisAxis) + WALL_CAMERA_SIDE_MARGIN);
float wallLit = max(wallVis, wallCameraSide);
reflectedLight.directDiffuse *= wallLit;
reflectedLight.indirectDiffuse *= wallLit;
reflectedLight.directSpecular *= wallLit;
reflectedLight.indirectSpecular *= wallLit;
reflectedLight.indirectDiffuse += lampPool(wallLampUv, wallHeightFade * mix(1.0, WALL_TOP_POOL_FRACTION, wallUpFace)) * wallLit * BRDF_Lambert(diffuseColor.rgb);`;
// Scene fog is mixed in after visibility kills the light, so unseen surfaces would still tint as fog-coloured
// silhouettes behind walls. Re-mix the fog by visibility: invisible fragments keep the pre-fog colour (black).
const fogVisibilityInject = (visibility: string): string => `vec3 preVisibilityFog = gl_FragColor.rgb;
#include <fog_fragment>
gl_FragColor.rgb = mix(preVisibilityFog, gl_FragColor.rgb, ${visibility});`;
const WALL_LAMP_HEIGHT = '3.0';
const WALL_LAMP_BASE_FADE = '0.35';
const WALL_LAMP_OFFSET = '0.75';
const WALL_CAMERA_SIDE_MARGIN = '1.2';
const WALL_TOP_POOL_FRACTION = '0.3';

export interface WallFxUniforms {
  player: { value: Vector3 };
  camera: { value: Vector3 };
  cutHeight: { value: number };
  textureScale: { value: number };
}

/** Adds the baked lamp pools to the shared floor material, sampled by world XZ through the lightmap bounds. */
export function applyFloorLampLightmap(material: MeshStandardMaterial, options: { lamp: LampLightmapUniforms; visibility: VisibilityUniforms; macro: Texture }): void {
  const { lamp, visibility } = options;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lampMap = lamp.map;
    shader.uniforms.lampMapMin = lamp.min;
    shader.uniforms.lampMapSize = lamp.size;
    shader.uniforms.lampTime = lamp.time;
    shader.uniforms.lampFlickerStrength = lamp.flicker;
    shader.uniforms.visibilityMap = visibility.map;
    shader.uniforms.macroMap = { value: options.macro };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', LAMP_VERTEX_INJECT)
      .replace('#include <begin_vertex>', FLOOR_VERTEX_MAIN_INJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', LAMP_FRAGMENT_INJECT)
      .replace('#include <map_fragment>', FLOOR_MAP_INJECT)
      .replace('#include <roughnessmap_fragment>', FLOOR_ROUGHNESS_INJECT)
      .replace('#include <lights_fragment_end>', LAMP_LIGHT_INJECT)
      .replace('#include <fog_fragment>', fogVisibilityInject('playerVis'));
  };
  material.customProgramCacheKey = () => 'floor-lamp-lightmap';
  material.needsUpdate = true;
}

/**
 * Shared wall material patch: world-space triplanar albedo (removes per-wall UV stretch) plus the camera-to-player
 * cutaway that keeps the player readable in the oblique view without hiding occluded enemies elsewhere.
 */
export function applyWallMaterial(material: MeshStandardMaterial, options: { cutHeight: number; textureScale: number; lamp: LampLightmapUniforms; visibility: VisibilityUniforms; macro: Texture }): WallFxUniforms {
  const { lamp, visibility } = options;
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
    shader.uniforms.lampMap = lamp.map;
    shader.uniforms.lampMapMin = lamp.min;
    shader.uniforms.lampMapSize = lamp.size;
    shader.uniforms.lampTime = lamp.time;
    shader.uniforms.lampFlickerStrength = lamp.flicker;
    shader.uniforms.visibilityMap = visibility.map;
    shader.uniforms.macroMap = { value: options.macro };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', WALL_VERTEX_INJECT).replace('#include <worldpos_vertex>', WALL_VERTEX_MAIN_INJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', WALL_FRAGMENT_INJECT)
      .replace('#include <map_fragment>', WALL_MAP_INJECT.replace('WALL_ROCK_TOP_DARKEN', WALL_ROCK_TOP_DARKEN).replace('WALL_MACRO_MIN', WALL_MACRO_MIN).replace('WALL_MACRO_MAX', WALL_MACRO_MAX))
      .replace('#include <lights_fragment_end>', WALL_LAMP_LIGHT_INJECT.replace('WALL_LAMP_HEIGHT', WALL_LAMP_HEIGHT).replace('WALL_LAMP_BASE_FADE', WALL_LAMP_BASE_FADE).replace('WALL_LAMP_OFFSET', WALL_LAMP_OFFSET).replace('WALL_CAMERA_SIDE_MARGIN', WALL_CAMERA_SIDE_MARGIN).replace('WALL_TOP_POOL_FRACTION', WALL_TOP_POOL_FRACTION))
      .replace('#include <fog_fragment>', fogVisibilityInject('wallLit'))
      .replace('#include <dithering_fragment>', WALL_CUTAWAY_INJECT);
  };
  material.customProgramCacheKey = () => 'wall-triplanar-cutaway';
  material.needsUpdate = true;
  return uniforms;
}

type VisibilityFadeChannel = 'alpha' | 'color';

const MASK_FADE_VERTEX = `#include <common>
varying vec2 vMaskUv;
uniform vec2 maskMin;
uniform vec2 maskSize;`;
const MASK_FADE_MAIN = `#include <begin_vertex>
vec4 maskWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
maskWorld = instanceMatrix * maskWorld;
#endif
maskWorld = modelMatrix * maskWorld;
vMaskUv = (maskWorld.xz - maskMin) / maskSize;`;
const MASK_FADE_FRAGMENT = `#include <common>
varying vec2 vMaskUv;
uniform sampler2D maskMap;`;
const MASK_FADE_APPLY: Record<VisibilityFadeChannel, string> = {
  alpha: 'gl_FragColor.a *= texture2D(maskMap, vMaskUv).r;',
  color: 'gl_FragColor.rgb *= texture2D(maskMap, vMaskUv).r;',
};

/**
 * Fades particles, blood stains and region tints by the player's sight mask. These draw in bulk or sit on the floor,
 * so per-object culling cannot separate what is behind a wall; each fragment fades when its own XZ is unseen.
 */
export function applyVisibilityFade(material: Material, options: { visibility: VisibilityUniforms; mask: LampLightmapUniforms; channel: VisibilityFadeChannel }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.maskMap = options.visibility.map;
    shader.uniforms.maskMin = options.mask.min;
    shader.uniforms.maskSize = options.mask.size;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', MASK_FADE_VERTEX)
      .replace('#include <begin_vertex>', MASK_FADE_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', MASK_FADE_FRAGMENT)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${MASK_FADE_APPLY[options.channel]}`);
  };
  material.customProgramCacheKey = () => `visibility-fade-${options.channel}`;
  material.needsUpdate = true;
}
