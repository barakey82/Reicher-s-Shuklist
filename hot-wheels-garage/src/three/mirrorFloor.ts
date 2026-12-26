import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export interface FloorLook {
  color: number;
  /** 0 = matt, 1 = mirror. */
  shine: number;
  blur: number;
  seam: number;
  seamColor: number;
  seamStrength: number;
}

/** Polished floor with a real, slightly blurred reflection of the room. */
export class MirrorFloor {
  readonly mesh: Reflector;
  private target: THREE.WebGLRenderTarget;

  constructor(width: number, depth: number, look: FloorLook, fog: THREE.FogExp2) {
    this.mesh = new Reflector(new THREE.PlaneGeometry(width, depth), {
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.002,
      multisample: 0,
      shader: {
        name: 'MirrorFloor',
        uniforms: {
          color: { value: null },
          tDiffuse: { value: null },
          textureMatrix: { value: null },
          base: { value: new THREE.Color(look.color) },
          seamColor: { value: new THREE.Color(look.seamColor) },
          seam: { value: new THREE.Vector2(look.seam, look.seamStrength) },
          shine: { value: look.shine },
          blur: { value: look.blur },
          haze: { value: fog.color.clone() },
          density: { value: fog.density },
        },
        vertexShader: `
          uniform mat4 textureMatrix;
          varying vec4 vUv; varying vec3 vWorld;
          void main() {
            vUv = textureMatrix * vec4(position, 1.);
            vWorld = (modelMatrix * vec4(position, 1.)).xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
          }`,
        fragmentShader: `
          uniform sampler2D tDiffuse; uniform vec3 base, seamColor, haze; uniform vec2 seam;
          uniform float shine, blur, density;
          varying vec4 vUv; varying vec3 vWorld;
          void main() {
            vec2 uv = vUv.xy / vUv.w;
            vec3 sum = vec3(0.); float total = 0.;
            for (int i = -2; i <= 2; i++) for (int j = -1; j <= 1; j++) {
              float w = 1. / (1. + float(i*i) * .5 + float(j*j));
              sum += texture2D(tDiffuse, uv + vec2(float(j) * .5, float(i)) * blur).rgb * w;
              total += w;
            }
            vec3 mirror = min(sum / total, vec3(4.));
            vec3 toEye = cameraPosition - vWorld;
            float far = length(toEye);
            float graze = pow(1. - max(0., toEye.y / far), 3.);
            vec2 cell = abs(fract(vWorld.xz / seam.x - .5) - .5) * seam.x;
            vec2 aa = fwidth(vWorld.xz) + .006;
            vec2 line = 1. - smoothstep(aa * .5, aa * 1.5, cell);
            vec3 c = mix(base, seamColor, max(line.x, line.y) * seam.y / (1. + far * .05));
            c = c * (1. - shine * graze * .5) + mirror * shine * mix(.38, 1., graze);
            c = mix(haze, c, exp(-density * density * far * far));
            gl_FragColor = vec4(c, 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      },
    });
    this.mesh.rotation.x = -Math.PI / 2;
    this.target = this.mesh.getRenderTarget();
  }

  private get uniforms() {
    return (this.mesh.material as THREE.ShaderMaterial).uniforms;
  }

  resize(width: number, height: number, quality: number) {
    this.target.setSize(Math.max(64, Math.round(width * quality)), Math.max(64, Math.round(height * quality)));
  }

  setHaze(density: number) {
    this.uniforms.density.value = density;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
