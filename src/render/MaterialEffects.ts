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
uniform float floorWetness;
uniform float floorPackedRoughness;
uniform float floorMotion;
${LAMP_GLSL_COMMON}
${VISIBILITY_GLSL}`;
// Display-space albedo and roughness response to the map-wide grime/wetness channels. Wet patches catch the flashlight
// specular; the macro UV spans the whole map, so it cannot repeat with the 4 m tile texture.
const FLOOR_MACRO_ALBEDO_MIN = '0.66';
const FLOOR_MACRO_ALBEDO_MAX = '1.06';
const FLOOR_MACRO_WET_DARKEN = '0.78';
const FLOOR_MACRO_WET_ROUGHNESS = '0.38';
const FLOOR_ZONE_AO_STRENGTH = '0.88';
const FLOOR_WET_NORMAL_FLATTEN = '0.72';
const FLOOR_WET_RIPPLE_STRENGTH = '0.055';
const FLOOR_MAP_INJECT = `#include <map_fragment>
vec4 floorMacroSample = texture2D(macroMap, vLampUv);
float floorWet = clamp(floorMacroSample.g * floorWetness, 0.0, 1.0);
float floorZoneAo = diffuseColor.a;
diffuseColor.a = 1.0;
diffuseColor.rgb *= mix(1.0, floorZoneAo, ${FLOOR_ZONE_AO_STRENGTH});
diffuseColor.rgb *= mix(${FLOOR_MACRO_ALBEDO_MIN}, ${FLOOR_MACRO_ALBEDO_MAX}, floorMacroSample.r) * mix(1.0, ${FLOOR_MACRO_WET_DARKEN}, floorWet);`;
const FLOOR_ROUGHNESS_INJECT = `#include <roughnessmap_fragment>
if (floorPackedRoughness > 0.5) roughnessFactor *= texture2D(normalMap, vNormalMapUv).a;
roughnessFactor *= mix(1.0, ${FLOOR_MACRO_WET_ROUGHNESS}, floorWet);`;

export interface FloorDetailOptions {
  readonly normalMap: Texture;
  readonly albedoMap: Texture;
  readonly repeat: number;
  readonly normalStrength: number;
  readonly roughnessStrength: number;
  readonly albedoStrength: number;
  readonly aoStrength: number;
}

const FLOOR_DETAIL_COMMON = `uniform sampler2D detailNormalMap;
uniform sampler2D detailAlbedoMap;
uniform float detailRepeat;
uniform float detailNormalStrength;
uniform float detailRoughnessStrength;
uniform float detailAlbedoStrength;
uniform float detailAOStrength;`;

const FLOOR_DETAIL_ALBEDO = `vec4 detailAlbedoSample = texture2D(detailAlbedoMap, vMapUv * detailRepeat);
float detailAlbedo = detailAlbedoSample.r;
diffuseColor.rgb *= mix(1.0 - detailAlbedoStrength, 1.0 + detailAlbedoStrength, detailAlbedo);
diffuseColor.rgb *= mix(1.0, detailAlbedoSample.a, detailAOStrength);`;

const FLOOR_DETAIL_NORMAL = `vec3 detailNormal = texture2D(detailNormalMap, vMapUv * detailRepeat).xyz * 2.0 - 1.0;
detailNormal.xy *= detailNormalStrength;
float floorRipple = sin(vMapUv.x * 96.0 + lampTime * 2.0) * sin(vMapUv.y * 88.0 - lampTime * 1.6);
detailNormal.xy += vec2(floorRipple) * floorWet * ${FLOOR_WET_RIPPLE_STRENGTH};
if (floorMotion > 1.5 && floorMotion < 2.5) {
  float floorHeat = sin(vMapUv.x * 140.0 + lampTime * 2.4) * sin(vMapUv.y * 110.0 - lampTime * 1.9);
  detailNormal.xy += vec2(floorHeat) * 0.018 * (1.0 - floorWet * 0.35);
}
if (floorMotion > 2.5) {
  float floorSeep = sin(vMapUv.x * 28.0 - lampTime * 0.4) * sin(vMapUv.y * 32.0 + lampTime * 0.33);
  detailNormal.xy += vec2(floorSeep) * 0.012 * (0.45 + floorWet * 0.55);
}
normal = normalize(normal + tbn * vec3(detailNormal.xy, 0.0));`;

const FLOOR_DETAIL_ROUGHNESS = `float detailRoughness = detailAlbedoSample.g;
roughnessFactor = clamp(roughnessFactor * mix(1.0 - detailRoughnessStrength, 1.0 + detailRoughnessStrength, detailRoughness), 0.04, 1.0);`;
// Alpha is the walkable mask: the floor only exists outside building and barrier footprints.
const LAMP_LIGHT_INJECT = `#include <lights_fragment_end>
vec4 lampSample = texture2D(lampMap, vLampUv);
if (lampSample.a < 0.5) discard;
float playerVis = playerVisibility(vLampUv);
reflectedLight.directDiffuse *= playerVis;
reflectedLight.indirectDiffuse *= playerVis;
reflectedLight.directSpecular *= playerVis;
reflectedLight.indirectSpecular *= playerVis;
reflectedLight.indirectDiffuse += lampPool(vLampUv, 1.0) * playerVis * BRDF_Lambert(diffuseColor.rgb);
if (floorMotion > 0.5 && floorMotion < 1.5) {
  float floorPulse = 0.5 + 0.5 * sin(lampTime * 1.7 + vMapUv.x * 26.0 + vMapUv.y * 21.0);
  totalEmissiveRadiance += vec3(0.02, 0.055, 0.015) * floorPulse * (0.35 + 0.65 * detailAlbedo) * (1.0 - floorWet);
}`;
const FLOOR_VERTEX_MAIN_INJECT = `#include <begin_vertex>
vec4 lampWorld = modelMatrix * vec4(transformed, 1.0);
vLampUv = (lampWorld.xz - lampMapMin) / lampMapSize;`;
// Scene fog is mixed in after visibility kills the light, so unseen surfaces would still tint as fog-coloured
// silhouettes behind walls. Re-mix the fog by visibility: invisible fragments keep the pre-fog colour (black).
const fogVisibilityInject = (visibility: string): string => `vec3 preVisibilityFog = gl_FragColor.rgb;
#include <fog_fragment>
gl_FragColor.rgb = mix(preVisibilityFog, gl_FragColor.rgb, ${visibility});`;

export interface FacadeFxUniforms {
  player: { value: Vector3 };
  camera: { value: Vector3 };
}

export function createFacadeFxUniforms(): FacadeFxUniforms {
  return { player: { value: new Vector3() }, camera: { value: new Vector3() } };
}

const FACADE_VERTEX_INJECT = `#include <common>
varying vec3 vFacadeWorld;
varying vec3 vFacadeNormal;`;
const FACADE_VERTEX_MAIN_INJECT = `#include <begin_vertex>
vFacadeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vFacadeNormal = normalize(mat3(modelMatrix) * objectNormal);`;
const FACADE_FRAGMENT_INJECT = `#include <common>
varying vec3 vFacadeWorld;
varying vec3 vFacadeNormal;
uniform vec3 facadePlayer;
uniform vec3 facadeCamera;
${LAMP_GLSL_COMMON}
${VISIBILITY_GLSL}`;
// Facades sample the floor lightmap in front of their own normal, never inside the footprint. Roofs skip the 2D sight
// mask (the building's own footprint always blocks it) and take only a fraction of the ground lamp pool.
const FACADE_LIGHT_INJECT = `#include <lights_fragment_end>
vec3 facadeNormal = normalize(vFacadeNormal);
float facadeUp = smoothstep(0.6, 0.95, facadeNormal.y);
vec2 facadeUv = clamp((vFacadeWorld.xz + facadeNormal.xz * 0.75 - lampMapMin) / lampMapSize, 0.0, 1.0);
float facadeVis = playerVisibility(facadeUv);
vec2 facadeAxis = facadePlayer.xz - facadeCamera.xz;
float facadeAlong = dot(vFacadeWorld.xz - facadeCamera.xz, normalize(facadeAxis));
float facadeCameraSide = step(0.6, facadeAlong) * step(facadeAlong, length(facadeAxis) + 1.2);
float facadeLit = mix(max(facadeVis, facadeCameraSide), 1.0, facadeUp);
float facadeHeightFade = mix(1.0, 0.4, clamp(vFacadeWorld.y / 8.0, 0.0, 1.0));
reflectedLight.directDiffuse *= facadeLit;
reflectedLight.indirectDiffuse *= facadeLit;
reflectedLight.directSpecular *= facadeLit;
reflectedLight.indirectSpecular *= facadeLit;
reflectedLight.indirectDiffuse += lampPool(facadeUv, facadeHeightFade * mix(1.0, 0.12, facadeUp)) * facadeLit * BRDF_Lambert(diffuseColor.rgb);`;

/** Adds baked street-lamp pools and the player sight mask to a whole building model without changing its baked maps. */
export function applyFacadeLampLightmap(material: MeshStandardMaterial, options: { lamp: LampLightmapUniforms; visibility: VisibilityUniforms; uniforms: FacadeFxUniforms }): void {
  const { lamp, visibility, uniforms } = options;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.facadePlayer = uniforms.player;
    shader.uniforms.facadeCamera = uniforms.camera;
    shader.uniforms.lampMap = lamp.map;
    shader.uniforms.lampMapMin = lamp.min;
    shader.uniforms.lampMapSize = lamp.size;
    shader.uniforms.lampTime = lamp.time;
    shader.uniforms.lampFlickerStrength = lamp.flicker;
    shader.uniforms.visibilityMap = visibility.map;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', FACADE_VERTEX_INJECT)
      .replace('#include <begin_vertex>', FACADE_VERTEX_MAIN_INJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FACADE_FRAGMENT_INJECT)
      .replace('#include <lights_fragment_end>', FACADE_LIGHT_INJECT)
      .replace('#include <fog_fragment>', fogVisibilityInject('facadeLit'));
  };
  material.customProgramCacheKey = () => 'facade-lamp-lightmap';
  material.needsUpdate = true;
}

/** Adds the baked lamp pools to a floor material; optional detail maps add tiled micro-normal and roughness. */
export function applyFloorLampLightmap(material: MeshStandardMaterial, options: { lamp: LampLightmapUniforms; visibility: VisibilityUniforms; macro: Texture; wetness?: number; packedRoughness?: boolean; motion?: number; detail?: FloorDetailOptions }): void {
  const { lamp, visibility, detail } = options;
  const fragmentCommon = detail ? `${LAMP_FRAGMENT_INJECT}\n${FLOOR_DETAIL_COMMON}` : LAMP_FRAGMENT_INJECT;
  const mapInject = detail ? `${FLOOR_MAP_INJECT}\n${FLOOR_DETAIL_ALBEDO}` : FLOOR_MAP_INJECT;
  const normalFlatten = `normal = normalize(mix(normal, floorBaseNormal, floorWet * ${FLOOR_WET_NORMAL_FLATTEN}));`;
  const normalInject = detail
    ? `vec3 floorBaseNormal = normal;\n#include <normal_fragment_maps>\n${FLOOR_DETAIL_NORMAL}\n${normalFlatten}`
    : `vec3 floorBaseNormal = normal;\n#include <normal_fragment_maps>\n${normalFlatten}`;
  const roughnessInject = detail ? `${FLOOR_ROUGHNESS_INJECT}\n${FLOOR_DETAIL_ROUGHNESS}` : FLOOR_ROUGHNESS_INJECT;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lampMap = lamp.map;
    shader.uniforms.lampMapMin = lamp.min;
    shader.uniforms.lampMapSize = lamp.size;
    shader.uniforms.lampTime = lamp.time;
    shader.uniforms.lampFlickerStrength = lamp.flicker;
    shader.uniforms.visibilityMap = visibility.map;
    shader.uniforms.macroMap = { value: options.macro };
    shader.uniforms.floorWetness = { value: options.wetness ?? 1 };
    shader.uniforms.floorPackedRoughness = { value: options.packedRoughness ? 1 : 0 };
    shader.uniforms.floorMotion = { value: options.motion ?? 0 };
    if (detail) {
      shader.uniforms.detailNormalMap = { value: detail.normalMap };
      shader.uniforms.detailAlbedoMap = { value: detail.albedoMap };
      shader.uniforms.detailRepeat = { value: detail.repeat };
      shader.uniforms.detailNormalStrength = { value: detail.normalStrength };
      shader.uniforms.detailRoughnessStrength = { value: detail.roughnessStrength };
      shader.uniforms.detailAlbedoStrength = { value: detail.albedoStrength };
      shader.uniforms.detailAOStrength = { value: detail.aoStrength };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', LAMP_VERTEX_INJECT)
      .replace('#include <begin_vertex>', FLOOR_VERTEX_MAIN_INJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', fragmentCommon)
      .replace('#include <map_fragment>', mapInject)
      .replace('#include <roughnessmap_fragment>', roughnessInject)
      .replace('#include <normal_fragment_maps>', normalInject)
      .replace('#include <lights_fragment_end>', LAMP_LIGHT_INJECT)
      .replace('#include <fog_fragment>', fogVisibilityInject('playerVis'));
  };
  material.customProgramCacheKey = () => detail ? 'floor-lamp-detail' : 'floor-lamp-lightmap';
  material.needsUpdate = true;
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
