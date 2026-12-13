// ============================================================
// FRAGLINE — post processing
// HDR render target -> threshold bright pass -> separable gaussian
// bloom -> composite with ACES tone mapping, exposure and vignette.
// Deliberately self contained (no three/examples imports) so it works
// with the vendored three build and can be constructed without a DOM.
// ============================================================
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BRIGHT_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse;
uniform float threshold;
uniform float knee;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float lum = max(max(c.r, c.g), c.b);
  float soft = clamp(lum - threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 0.0001);
  float contrib = max(soft, lum - threshold) / max(lum, 0.0001);
  gl_FragColor = vec4(c * contrib, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 direction;
varying vec2 vUv;
void main() {
  vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
  sum += (texture2D(tDiffuse, vUv + direction * 1.3846153846).rgb
        + texture2D(tDiffuse, vUv - direction * 1.3846153846).rgb) * 0.3162162162;
  sum += (texture2D(tDiffuse, vUv + direction * 3.2307692308).rgb
        + texture2D(tDiffuse, vUv - direction * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(sum, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse;
uniform sampler2D tBloom;
uniform float bloomStrength;
uniform float exposure;
uniform float vignette;
uniform float saturation;
varying vec2 vUv;

vec3 acesFilmic(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

void main() {
  vec3 scene = texture2D(tDiffuse, vUv).rgb;
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  vec3 col = scene + bloom * bloomStrength;
  col *= exposure;
  col = acesFilmic(col);
  // gentle filmic grade: a touch of saturation and a soft vignette
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, saturation);
  vec2 q = vUv - 0.5;
  col *= 1.0 - dot(q, q) * vignette;
  gl_FragColor = vec4(linearToSRGB(col), 1.0);
}`;

export class PostFX {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {{bloom?:boolean, bloomStrength?:number, bloomThreshold?:number,
   *          exposure?:number, vignette?:number, saturation?:number, samples?:number}} opts
   */
  constructor(renderer, opts = {}) {
    this.renderer = renderer;
    this.enabled = opts.bloom !== false;
    this.bloomStrength = opts.bloomStrength ?? 0.45;
    this.bloomThreshold = opts.bloomThreshold ?? 0.85;
    this.knee = opts.knee ?? 0.35;
    this.exposure = opts.exposure ?? 1.0;
    this.vignette = opts.vignette ?? 0.28;
    this.saturation = opts.saturation ?? 1.06;
    this.samples = opts.samples ?? 4;

    const halfFloat = THREE.HalfFloatType;
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, {
      type: halfFloat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples: this.samples,
    });
    this.sceneRT.texture.name = 'fragline.scene';
    this.brightRT = new THREE.WebGLRenderTarget(1, 1, {
      type: halfFloat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    });
    this.blurA = new THREE.WebGLRenderTarget(1, 1, {
      type: halfFloat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    });
    this.blurB = new THREE.WebGLRenderTarget(1, 1, {
      type: halfFloat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: BRIGHT_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        threshold: { value: this.bloomThreshold },
        knee: { value: this.knee },
      },
      depthTest: false, depthWrite: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: BLUR_FRAG,
      uniforms: { tDiffuse: { value: null }, direction: { value: new THREE.Vector2() } },
      depthTest: false, depthWrite: false,
    });
    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        tBloom: { value: null },
        bloomStrength: { value: this.enabled ? this.bloomStrength : 0.0 },
        exposure: { value: this.exposure },
        vignette: { value: this.vignette },
        saturation: { value: this.saturation },
      },
      depthTest: false, depthWrite: false,
    });

    this.width = 0;
    this.height = 0;
  }

  // MSAA sample count is baked into the render target, so changing it means
  // recreating the HDR target (cheap: it is reallocated on the next frame).
  setSamples(n) {
    const samples = Math.max(0, Math.min(8, Math.floor(n)));
    if (samples === this.samples) return;
    this.samples = samples;
    this.sceneRT.dispose();
    this.sceneRT = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples,
    });
    this.sceneRT.texture.name = 'fragline.scene';
    this.width = 0;
    this.height = 0;
  }

  setSize(width, height) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    this.sceneRT.setSize(w, h);
    const bw = Math.max(1, Math.floor(w / 2));
    const bh = Math.max(1, Math.floor(h / 2));
    this.brightRT.setSize(bw, bh);
    this.blurA.setSize(bw, bh);
    this.blurB.setSize(bw, bh);
  }

  configure({ bloom, bloomStrength, exposure, vignette } = {}) {
    if (typeof bloom === 'boolean') {
      this.enabled = bloom;
      this.compositeMat.uniforms.bloomStrength.value = this.enabled ? this.bloomStrength : 0.0;
    }
    if (typeof bloomStrength === 'number') {
      this.bloomStrength = bloomStrength;
      this.compositeMat.uniforms.bloomStrength.value = this.enabled ? bloomStrength : 0.0;
    }
    if (typeof exposure === 'number') {
      this.exposure = exposure;
      this.compositeMat.uniforms.exposure.value = exposure;
    }
    if (typeof vignette === 'number') {
      this.vignette = vignette;
      this.compositeMat.uniforms.vignette.value = vignette;
    }
  }

  _blit(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  render(scene, camera) {
    const renderer = this.renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.setSize(size.x, size.y);

    // 1. scene into the HDR target
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear();
    renderer.render(scene, camera);

    // 2. bright pass at half resolution
    if (this.enabled) {
      this.brightMat.uniforms.tDiffuse.value = this.sceneRT.texture;
      this.brightMat.uniforms.threshold.value = this.bloomThreshold;
      this._blit(this.brightMat, this.brightRT);

      // 3. separable gaussian, two iterations for a wide soft falloff
      const px = 1 / this.brightRT.width;
      const py = 1 / this.brightRT.height;
      let src = this.brightRT;
      for (const radius of [1.0, 2.2]) {
        this.blurMat.uniforms.tDiffuse.value = src.texture;
        this.blurMat.uniforms.direction.value.set(px * radius, 0);
        this._blit(this.blurMat, this.blurA);

        this.blurMat.uniforms.tDiffuse.value = this.blurA.texture;
        this.blurMat.uniforms.direction.value.set(0, py * radius);
        this._blit(this.blurMat, this.blurB);
        src = this.blurB;
      }
    }

    // 4. composite to the canvas
    this.compositeMat.uniforms.tDiffuse.value = this.sceneRT.texture;
    this.compositeMat.uniforms.tBloom.value = this.enabled ? this.blurB.texture : this.brightRT.texture;
    this.quad.material = this.compositeMat;
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCamera);
  }

  dispose() {
    this.sceneRT.dispose();
    this.brightRT.dispose();
    this.blurA.dispose();
    this.blurB.dispose();
    this.quad.geometry.dispose();
    this.brightMat.dispose();
    this.blurMat.dispose();
    this.compositeMat.dispose();
  }
}
