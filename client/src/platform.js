// ============================================================
// FRAGLINE — platform & capability detection
// Decides: which platform shell we run in, which control scheme is
// active, how powerful the device is, and the safe screen area.
// Everything here is advisory: the player can always override it.
// ============================================================

export const PLATFORMS = {
  LINUX: 'linux', WINDOWS: 'windows', MACOS: 'macos',
  ANDROID: 'android', IOS: 'ios', CHROMEOS: 'chromeos', STEAMDECK: 'steamdeck', WEB: 'web',
};

function ua() {
  return (typeof navigator !== 'undefined' && navigator.userAgent) || '';
}

// Electron / Capacitor / plain browser detection
export function detectShell() {
  if (typeof window === 'undefined') return 'node';
  if (window.fraglineNative?.isDesktop) return 'electron';
  if (window.Capacitor?.isNativePlatform?.()) return 'capacitor';
  return 'browser';
}

export function detectPlatform() {
  const u = ua().toLowerCase();
  const p = (typeof navigator !== 'undefined' && navigator.platform || '').toLowerCase();
  // native shells report their real OS through the preload bridge
  const nativeOs = (typeof window !== 'undefined' && window.fraglineNative?.platform) || '';
  if (nativeOs === 'android' || nativeOs === 'ios' || nativeOs === 'windows' || nativeOs === 'macos' || nativeOs === 'linux') {
    return nativeOs === 'linux' && /steam/.test(u) ? PLATFORMS.LINUX : nativeOs;
  }
  if (/android/.test(u)) return PLATFORMS.ANDROID;
  if (/iphone|ipod/.test(u)) return PLATFORMS.IOS;
  // iPadOS 13+ reports itself as Macintosh. Every browser defines the
  // ontouchend property, so the only trustworthy signal is multi-touch.
  const touchPoints = (typeof navigator !== 'undefined' && navigator.maxTouchPoints) || 0;
  if (/ipad/.test(u) || (/macintosh/.test(u) && touchPoints > 1)) return PLATFORMS.IOS;
  // Steam Deck reports desktop Linux; SteamOS in the UA is the giveaway
  if (/steamdeck|steam deck|steamos/.test(u)) return PLATFORMS.STEAMDECK;
  if (/cros/.test(u)) return PLATFORMS.CHROMEOS;
  if (/win/.test(p) || /windows/.test(u)) return PLATFORMS.WINDOWS;
  if (/mac/.test(p) || /mac os x/.test(u)) return PLATFORMS.MACOS;
  if (/linux|x11/.test(p) || /linux/.test(u)) return PLATFORMS.LINUX;
  return PLATFORMS.WEB;
}

export function isMobilePlatform(platform) {
  return platform === PLATFORMS.ANDROID || platform === PLATFORMS.IOS;
}

// Handheld gaming devices: touch plus built-in controls, small screen
export function isHandheld(platform) {
  return platform === PLATFORMS.STEAMDECK;
}

export function detectFormFactor(platform = detectPlatform()) {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 800;
  const shortSide = Math.min(w, h);
  if (!isMobilePlatform(platform) && !/ontouchstart/.test('ontouchstart' in window ? 'ontouchstart' : '')) {
    // touchscreen laptops still count as laptops
    if (w >= 900) return 'desktop';
  }
  if (isMobilePlatform(platform)) {
    if (shortSide >= 600 || w >= 900) return 'tablet';
    return 'phone';
  }
  if (isHandheld(platform)) return 'handheld';
  if (w >= 2000) return 'ultrawide';
  if (w >= 1200) return 'desktop';
  if (w >= 900) return 'laptop';
  return 'compact';
}

// true when the primary pointer is coarse (finger) rather than a mouse
export function hasTouch() {
  if (typeof window === 'undefined') return false;
  return (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  if (window.matchMedia?.('(display-mode: window-controls-overlay)').matches) return true;
  return navigator.standalone === true;
}

// ------------------------------------------------------------------
// Hardware capability tier
// ------------------------------------------------------------------
export function gpuRenderer() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return String(name || '');
  } catch { return ''; }
}

// Rough device class: 'low' | 'mid' | 'high'
export function detectTier() {
  const mem = navigator.deviceMemory || 4;              // GB (Chromium only)
  const cores = navigator.hardwareConcurrency || 4;
  const gpu = gpuRenderer().toLowerCase();
  const mobile = isMobilePlatform(detectPlatform());
  const pixels = (window.screen?.width || 1280) * (window.screen?.height || 800) * (window.devicePixelRatio || 1);

  let score = 0;
  score += Math.min(4, cores / 2);                       // 2 → 1, 8 → 4
  score += Math.min(4, mem / 2);                         // 4GB → 2, 8GB → 4
  if (/rtx|radeon rx|arc a|apple m[1-9]|adreno 7|mali-g7|mali-g8/.test(gpu)) score += 3;
  else if (/intel|uhd|hd graphics|adreno 6|mali-g5|powervr/.test(gpu)) score += 1;
  if (mobile) score -= 1.5;
  if (pixels > 4.2e6) score -= 1;                        // 4K+ displays
  if (isStandalone()) score += 0.5;

  if (score >= 8) return 'high';
  if (score >= 4.5) return 'mid';
  return 'low';
}

export function capabilities() {
  const platform = detectPlatform();
  return {
    platform,
    shell: detectShell(),
    formFactor: detectFormFactor(platform),
    mobile: isMobilePlatform(platform),
    touch: hasTouch(),
    standalone: isStandalone(),
    tier: detectTier(),
    maxTouchPoints: navigator.maxTouchPoints || 0,
    deviceMemory: navigator.deviceMemory || null,
    cores: navigator.hardwareConcurrency || null,
    dpr: window.devicePixelRatio || 1,
    screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
    gpu: gpuRenderer(),
    gamepad: typeof navigator.getGamepads === 'function',
  };
}

// ------------------------------------------------------------------
// Input scheme selection
// ------------------------------------------------------------------
// 'touch' | 'gamepad' | 'kbm'
export function detectInputScheme(caps = capabilities(), settings = {}) {
  // a player-chosen scheme always wins over detection
  const forced = settings.scheme;
  if (forced === 'touch' || forced === 'gamepad' || forced === 'kbm') return forced;
  if (typeof navigator.getGamepads === 'function') {
    const pads = navigator.getGamepads();
    for (const pad of pads) if (pad && pad.connected) return 'gamepad';
  }
  if (caps.mobile) return 'touch';
  // touch-first devices without a mouse (tablets, Chromebooks in tablet mode)
  if (caps.touch && caps.formFactor !== 'desktop' && caps.formFactor !== 'laptop' && caps.formFactor !== 'ultrawide') return 'touch';
  return 'kbm';
}

// safe-area insets for notched phones / rounded corners
export function safeInsets() {
  if (typeof getComputedStyle === 'undefined') return { top: 0, right: 0, bottom: 0, left: 0 };
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);pointer-events:none;';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const val = (v) => parseFloat(cs.paddingTop && v) || 0;
  const insets = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
  probe.remove();
  return insets;
}

export function applyPlatformClasses(caps = capabilities()) {
  const el = document.documentElement;
  el.dataset.platform = caps.platform;
  el.dataset.shell = caps.shell;
  el.dataset.form = caps.formFactor;
  el.dataset.tier = caps.tier;
  el.dataset.touch = caps.touch ? '1' : '0';
  el.dataset.standalone = caps.standalone ? '1' : '0';
  el.dataset.orientation = (window.innerHeight > window.innerWidth) ? 'portrait' : 'landscape';
  return caps;
}

// fires on rotation / resize / install-state changes
export function watchEnvironment(cb) {
  const fire = () => cb(capabilities());
  let t = null;
  const debounced = () => { clearTimeout(t); t = setTimeout(fire, 120); };
  window.addEventListener('resize', debounced, { passive: true });
  window.addEventListener('orientationchange', () => setTimeout(fire, 200), { passive: true });
  window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', fire);
  return () => {
    window.removeEventListener('resize', debounced);
    window.removeEventListener('orientationchange', fire);
  };
}
