// ============================================================
// FRAGLINE — graphics presets, hardware detection, dynamic resolution
// Five explicit tiers (verylow … ultra). A player's explicit choice is
// never overridden; "auto" detects a starting tier and then adjusts
// render scale at runtime to hold the frame budget.
// ============================================================

export const PRESETS = {
  verylow: {
    label: 'Very Low', pixelRatio: 0.6, shadows: false, shadowMapSize: 512,
    particles: 0.35, anisotropy: 1, fogFar: 0.65, material: 'basic',
    targetFps: 60, dynamicScale: true, antialias: false,
    // phase 22 render features (all of these are read by the renderer)
    textures: 0.25, textureSize: 64, accentLights: 0, ibl: false, bloom: false,
    normalMaps: false, ao: false,
  },
  low: {
    label: 'Low', pixelRatio: 0.75, shadows: true, shadowMapSize: 512,
    particles: 0.55, anisotropy: 1, fogFar: 0.75, material: 'lambert',
    targetFps: 60, dynamicScale: true, antialias: false,
    textures: 0.4, textureSize: 256, accentLights: 2, ibl: false, bloom: false,
    normalMaps: true, ao: true,
  },
  medium: {
    label: 'Medium', pixelRatio: 1, shadows: true, shadowMapSize: 1024,
    particles: 0.8, anisotropy: 2, fogFar: 0.85, material: 'standard',
    targetFps: 90, dynamicScale: true, antialias: true,
    textures: 0.7, textureSize: 256, accentLights: 4, ibl: true, bloom: false,
    normalMaps: true, ao: true,
  },
  high: {
    label: 'High', pixelRatio: 1.5, shadows: true, shadowMapSize: 2048,
    particles: 1, anisotropy: 4, fogFar: 1, material: 'standard',
    targetFps: 120, dynamicScale: false, antialias: true,
    textures: 1, textureSize: 256, accentLights: 4, ibl: true, bloom: true,
    bloomStrength: 0.42, normalMaps: true, ao: true,
  },
  ultra: {
    label: 'Ultra', pixelRatio: 2, shadows: true, shadowMapSize: 2048,
    particles: 1.4, anisotropy: 8, fogFar: 1.25, material: 'standard',
    targetFps: 144, dynamicScale: false, antialias: true,
    textures: 1, textureSize: 512, accentLights: 5, ibl: true, bloom: true,
    bloomStrength: 0.55, normalMaps: true, ao: true,
    // 1.2.5: soft PCF shadows, a little more exposure headroom and a slightly
    // wider contact shadow blur for the top tier
    softShadows: true, shadowRadius: 3.6, exposure: 1.08, vignette: 0.22,
  },
};

export const PRESET_ORDER = ['verylow', 'low', 'medium', 'high', 'ultra'];

// Hardware tier → recommended preset.
// 1.2.5: a capable desktop now starts on Ultra instead of High — the whole
// point of the top tier is that it is the default when the machine can take
// it. Anything weaker falls back one step at a time, and players can still
// pin a preset (settings.quality) or flip battery mode.
export function recommendPreset(tier, formFactor = 'desktop') {
  const mobile = formFactor === 'phone' || formFactor === 'tablet';
  if (mobile) return tier === 'high' ? 'medium' : tier === 'mid' ? 'low' : 'verylow';
  return tier === 'high' ? 'ultra' : tier === 'mid' ? 'high' : 'medium';
}

export function resolvePreset(settings, caps) {
  const chosen = settings.quality || 'auto';
  if (chosen !== 'auto' && PRESETS[chosen]) return { key: chosen, preset: PRESETS[chosen], auto: false };
  const key = recommendPreset(caps?.tier || 'mid', caps?.formFactor || 'desktop');
  return { key, preset: PRESETS[key], auto: true };
}

// ------------------------------------------------------------------
// Dynamic resolution: holds frame pacing by nudging render scale.
// Never changes renderer settings beyond pixel ratio, so gameplay
// animations and visibility are untouched.
// ------------------------------------------------------------------
export class DynamicResolution {
  constructor({ minScale = 0.6, maxScale = 1, targetFps = 60, baseDpr = null } = {}) {
    this.minScale = minScale;
    this.maxScale = maxScale;
    this.targetFps = targetFps;
    this.baseDpr = baseDpr;
    this.scale = maxScale;
    this.acc = 0;
    this.frames = 0;
    this.cooldown = 0;
    this.enabled = true;
  }

  update(dt, renderer) {
    if (!this.enabled || !renderer) return this.scale;
    this.acc += dt;
    this.frames++;
    this.cooldown -= dt;
    if (this.acc < 0.6) return this.scale;
    const fps = this.frames / this.acc;
    this.acc = 0;
    this.frames = 0;
    if (this.cooldown > 0) return this.scale;

    const upper = this.targetFps * 1.02;
    const lower = this.targetFps * 0.88;
    let next = this.scale;
    if (fps < lower) next = Math.max(this.minScale, this.scale - 0.08);
    else if (fps > upper && this.scale < this.maxScale) next = Math.min(this.maxScale, this.scale + 0.05);

    if (Math.abs(next - this.scale) > 0.001) {
      this.scale = Number(next.toFixed(2));
      this.apply(renderer);
      this.cooldown = 1.5; // avoid oscillation
    }
    return this.scale;
  }

  apply(renderer, baseDpr = null) {
    const base = baseDpr ?? this.baseDpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    renderer.setPixelRatio(Math.max(0.45, base * this.scale));
  }

  configure({ minScale, maxScale, targetFps, enabled, baseDpr }) {
    if (typeof minScale === 'number') this.minScale = minScale;
    if (typeof maxScale === 'number') this.maxScale = maxScale;
    if (typeof targetFps === 'number') this.targetFps = targetFps;
    if (typeof enabled === 'boolean') this.enabled = enabled;
    if (typeof baseDpr === 'number') this.baseDpr = baseDpr;
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale));
  }
}

// Battery saver: caps fps hard on mobile when the player asks for it.
export function batterySettings(enabled) {
  return enabled
    ? { fpsCap: 30, quality: 'verylow', shadows: false, dynamicScale: true }
    : null;
}
