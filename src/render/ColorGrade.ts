import { Color, Vector2 } from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RENDER } from './config';

const VERTEX_SHADER = `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Runs after OutputPass, so values are already tone mapped and sRGB encoded: offsets and grain are display-space.
const FRAGMENT_SHADER = `uniform sampler2D tDiffuse;
uniform float time;
uniform vec2 resolution;
uniform float saturation;
uniform float vignetteStrength;
uniform float grainStrength;
uniform vec3 shadowTint;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec3 color = texture2D(tDiffuse, vUv).rgb;
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color += shadowTint * (1.0 - smoothstep(0.0, 0.45, luma));
  color = mix(vec3(luma), color, saturation);
  vec2 aspect = vec2(resolution.x / max(resolution.y, 1.0), 1.0);
  float radius = length((vUv - 0.5) * aspect) / length(aspect * 0.5);
  color *= 1.0 - vignetteStrength * smoothstep(0.62, 1.05, radius);
  float frame = floor(time * 24.0);
  float grain = hash(vUv * resolution + vec2(frame * 1.37, frame * 2.11)) - 0.5;
  color += grain * grainStrength * (1.0 - smoothstep(0.5, 1.0, luma));
  gl_FragColor = vec4(color, 1.0);
}`;

/** Display-space grade: cold shadow lift, mild saturation, vignette and 24fps film grain. Last pass of the composer. */
export class ColorGrade {
  readonly pass: ShaderPass;

  constructor() {
    const tint = RENDER.grade.shadowTint;
    this.pass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        time: { value: 0 },
        resolution: { value: new Vector2(1, 1) },
        saturation: { value: RENDER.grade.saturation },
        vignetteStrength: { value: RENDER.grade.vignette },
        grainStrength: { value: RENDER.grade.grain },
        shadowTint: { value: new Color(tint[0], tint[1], tint[2]) },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
    });
  }

  update(options: { time: number; width: number; height: number }): void {
    this.pass.uniforms.time.value = options.time;
    (this.pass.uniforms.resolution.value as Vector2).set(options.width, options.height);
  }

  dispose(): void { this.pass.dispose(); }
}
