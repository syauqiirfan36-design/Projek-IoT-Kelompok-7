import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Modul Visualisasi Jantung 3D Titik (BodyParts3D)
 * API publik:
 *   setFinger(ada)
 *   setPhase(tahap)
 *   setBPM(nilai)
 *   beat()
 *   setDisplayMode(mode) // 'always' | 'stress_only'
 *   setConnected(terhubung)
 *   setSimulation(isSim)
 *   setThemeBackground(hexOrCss)
 *   setViewVisible(visible)
 *   reset()
 */

const HEART_COLOR_HEX = '#8b3a3a';
const gauss = (t, pusat, lebar) => Math.exp(-(((t - pusat) / lebar) ** 2) / 2);

const state = {
  connected: false,
  finger: false,
  phase: 'idle', // 'idle' | 'stabilizing' | 'acquiring' | 'calculating' | 'reporting' | 'waiting_for_removal' | 'disconnected'
  bpm: 0,
  displayMode: 'stress_only', // 'always' | 'stress_only'
  simulation: false,
  viewVisible: true,
  cardVisible: false,
  isAnimatingBeat: false,
  beatElapsed: 0,
  beatScaleS: 1,
  lastLiveBeatAt: 0,
  fallbackTimerAcc: 0,
  hideTimerId: null,
  renderLoopActive: false,
  lastFrameTime: 0,
  themeBg: '#e3e5de',
  statusOverride: ''
};

let cardEl = null;
let stageEl = null;
let bpmEl = null;
let statusEl = null;
let simBadgeEl = null;

let scene = null;
let camera = null;
let renderer = null;
let controls = null;
let uniform = null;
let resizeObserver = null;
let initialized = false;

function getMetaObject() {
  if (typeof META !== 'undefined' && META) return META;
  if (window.META) return window.META;
  throw new Error('Objek META titik jantung tidak ditemukan.');
}

function bacaTitik(meta) {
  const titikEl = document.getElementById('titik');
  if (!titikEl) throw new Error('Blok data titik (<script id="titik">) tidak ditemukan.');
  const biner = atob(titikEl.textContent.trim());
  const buf = Uint8Array.from(biner, c => c.charCodeAt(0)).buffer;
  const n = meta.n;
  const geo = new THREE.BufferGeometry();
  const attr = (nama, Tipe, awal, isi, normal) =>
    geo.setAttribute(nama, new THREE.BufferAttribute(new Tipe(buf, awal, n * isi), isi, normal));
  attr('position', Int16Array, 0,      3, true);
  attr('normal',   Int8Array,  n * 6,  3, true);
  attr('bobot',    Uint8Array, n * 9,  3, true);
  attr('jenis',    Uint8Array, n * 12, 1, false);
  return geo;
}

function initThree() {
  if (initialized) return true;
  stageEl = document.getElementById('heart3dStage');
  cardEl = document.getElementById('heartVisualCard');
  bpmEl = document.getElementById('heartVisualBpm');
  statusEl = document.getElementById('heartVisualStatus');
  simBadgeEl = document.getElementById('heartSimBadge');

  if (!stageEl || !cardEl) return false;

  const meta = getMetaObject();

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 0, 6.2);

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(new THREE.Color(state.themeBg));
  stageEl.appendChild(renderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.target.set(0, 0, 0);

  uniform = {
    uWarna:  { value: new THREE.Color(HEART_COLOR_HEX) },
    uLatar:  { value: new THREE.Color(state.themeBg) },
    uRedup:  { value: 0.55 },
    uUkuran: { value: 0.023 },
    uTinggi: { value: 320 },
    uA:      { value: 0 },
    uV:      { value: 0 },
    cv:      { value: new THREE.Vector3(...meta.cv) },
    ca:      { value: new THREE.Vector3(...meta.ca) },
    sumbu:   { value: new THREE.Vector3(...meta.axis) }
  };

  const bahan = new THREE.ShaderMaterial({
    uniforms: uniform,
    vertexShader: `
      attribute vec3 bobot;
      attribute float jenis;
      uniform float uUkuran, uTinggi, uA, uV;
      uniform vec3 cv, ca, sumbu;
      varying float vTerang;

      vec3 putarSumbu(vec3 p, vec3 k, float s) {
        return p * cos(s) + cross(k, p) * sin(s) + k * dot(k, p) * (1.0 - cos(s));
      }

      void main() {
        float ao = bobot.x, wa = bobot.y, wv = bobot.z;

        // ventrikel: mengecil dan sedikit memelintir seperti jantung asli
        vec3 r = position - cv;
        float h = dot(r, sumbu);
        vec3 sejajar = sumbu * h, tegak = r - sejajar;
        vec3 q = tegak * (1.0 - 0.17 * uV * wv) + sejajar * (1.0 - 0.09 * uV * wv);
        vec3 p = cv + putarSumbu(q, sumbu, uV * wv * h * 0.8);

        // atrium: berkontraksi lebih dulu
        p += (ca - p) * 0.13 * uA * wa;

        // pembuluh besar mengembang saat darah dipompa
        if (jenis > 0.5 && jenis < 1.5) p += normal * 0.006 * uV * (1.0 - wv);

        if (jenis > 1.5) p += normal * 0.007;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;

        vec3 n = normalize(normalMatrix * normal);
        float cahaya = max(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0);
        float tepi = pow(1.0 - abs(n.z), 2.5);
        float naungan = smoothstep(0.0, 0.75, ao);
        vTerang = (0.14 + 0.62 * cahaya + 0.25 * tepi) * (0.25 + 0.75 * naungan);
        if (jenis > 1.5) vTerang = 0.85 + 0.65 * cahaya;
        else if (jenis < 0.5) vTerang *= 0.74;
        if (n.z < -0.15) vTerang *= 0.3;
        vTerang *= 1.0 + 0.25 * uV * wv;

        float besar = jenis > 1.5 ? 1.1 : 1.0;
        gl_PointSize = uUkuran * besar * uTinggi * projectionMatrix[1][1] * 0.5 / -mv.z * modelMatrix[0][0] * 0.25;
      }`,
    fragmentShader: `
      uniform vec3 uWarna, uLatar;
      uniform float uRedup;
      varying float vTerang;
      void main() {
        if (length(gl_PointCoord - 0.5) > 0.5) discard;
        vec3 gelap = uWarna * 0.28;
        vec3 sedang = uWarna;
        vec3 cerah = min(uWarna * 1.48 + vec3(0.10, 0.04, 0.04), vec3(1.0));
        float t = clamp(vTerang, 0.0, 1.35);
        vec3 warna = t < 0.75
          ? mix(gelap, sedang, t / 0.75)
          : mix(sedang, cerah, (t - 0.75) / 0.60);
        warna = mix(warna, uLatar, clamp(uRedup, 0.0, 0.85));
        gl_FragColor = vec4(warna, 1.0);
        #include <colorspace_fragment>
      }`
  });

  const jantung = new THREE.Points(bacaTitik(meta), bahan);
  jantung.scale.setScalar(4);
  jantung.position.y = -0.1;
  jantung.frustumCulled = false;
  scene.add(jantung);

  resizeObserver = new ResizeObserver(() => {
    resizeRenderer();
  });
  resizeObserver.observe(stageEl);
  resizeRenderer();

  initialized = true;
  return true;
}

function resizeRenderer() {
  if (!initialized || !stageEl || !renderer || !camera || !uniform) return;
  const w = stageEl.clientWidth;
  const h = stageEl.clientHeight;
  if (w <= 0 || h <= 0) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  uniform.uTinggi.value = h * renderer.getPixelRatio();
}

function gerakkanJantung(atrium, ventrikel) {
  if (!uniform) return;
  uniform.uA.value = atrium;
  uniform.uV.value = ventrikel;
}

function hasValidBpm() {
  return Number.isFinite(state.bpm) && state.bpm >= 30 && state.bpm <= 200;
}

function canBeatNow() {
  if (!(state.connected || state.simulation)) return false;
  if (!state.finger && !state.simulation) return false;
  if (state.phase === 'idle' || state.phase === 'disconnected') return false;
  if (state.phase === 'stabilizing') return false;
  if (state.phase === 'waiting_for_removal' && state.displayMode !== 'always' && !state.simulation) {
    return false;
  }
  return hasValidBpm();
}

function triggerSingleBeat() {
  if (!canBeatNow()) return;
  const bpmClamped = Math.min(200, Math.max(30, state.bpm || 72));
  const lamaDetak = 60 / bpmClamped;
  state.beatScaleS = Math.min(1, Math.sqrt(lamaDetak / 0.83));
  state.beatElapsed = 0;
  state.isAnimatingBeat = true;
}

function renderFrame(nowMs) {
  if (!initialized || !state.renderLoopActive) return;
  const dt = Math.min(Math.max((nowMs - state.lastFrameTime) / 1000, 0), 0.1);
  state.lastFrameTime = nowMs;

  if (!canBeatNow()) {
    state.isAnimatingBeat = false;
    state.beatElapsed = 0;
    state.fallbackTimerAcc = 0;
    gerakkanJantung(0, 0);
  } else {
    // Fallback mengikuti BPM jika tidak ada event beat() dalam 2.2 detik (atau saat simulasi)
    const timeSinceRealBeat = nowMs - state.lastLiveBeatAt;
    if (state.simulation || timeSinceRealBeat > 2200) {
      const intervalSec = 60 / state.bpm;
      state.fallbackTimerAcc += dt;
      if (state.fallbackTimerAcc >= intervalSec) {
        state.fallbackTimerAcc %= intervalSec;
        triggerSingleBeat();
      }
    } else {
      state.fallbackTimerAcc = 0;
    }

    if (state.isAnimatingBeat) {
      state.beatElapsed += dt;
      const t = state.beatElapsed / (state.beatScaleS || 1);
      if (t >= 0.72) {
        state.isAnimatingBeat = false;
        gerakkanJantung(0, 0);
      } else {
        const atrium = gauss(t, 0.17, 0.035);
        const ventrikel = gauss(t, 0.35, t < 0.35 ? 0.035 : 0.075);
        gerakkanJantung(atrium, ventrikel);
      }
    } else {
      gerakkanJantung(0, 0);
    }
  }

  if (uniform) {
    const isDimmed = state.displayMode === 'always'
      && (!state.connected && !state.simulation || (!state.finger && !state.simulation));
    const isReadingWait = state.phase === 'stabilizing' || (!hasValidBpm() && state.finger);
    const targetRedup = isDimmed ? 0.58 : (isReadingWait ? 0.15 : 0.0);
    uniform.uRedup.value += (targetRedup - uniform.uRedup.value) * Math.min(1, dt * 8);
  }

  controls.update();
  renderer.render(scene, camera);
}

function updateRenderLoopState() {
  if (!initialized || !renderer) return;
  const shouldRender = state.cardVisible && state.viewVisible && !document.hidden;
  if (shouldRender && !state.renderLoopActive) {
    state.renderLoopActive = true;
    state.lastFrameTime = performance.now();
    resizeRenderer();
    renderer.setAnimationLoop(renderFrame);
  } else if (!shouldRender && state.renderLoopActive) {
    state.renderLoopActive = false;
    renderer.setAnimationLoop(null);
  }
}

function cancelPendingHide() {
  if (state.hideTimerId) {
    clearTimeout(state.hideTimerId);
    state.hideTimerId = null;
  }
}

function updateVisibilityAndText() {
  if (!cardEl) cardEl = document.getElementById('heartVisualCard');
  if (!bpmEl) bpmEl = document.getElementById('heartVisualBpm');
  if (!statusEl) statusEl = document.getElementById('heartVisualStatus');
  if (!simBadgeEl) simBadgeEl = document.getElementById('heartSimBadge');

  // Update simulation badge
  if (simBadgeEl) simBadgeEl.hidden = !state.simulation;

  // Visibility rule (Mode A vs Mode B)
  if (state.displayMode === 'always') {
    cancelPendingHide();
    state.cardVisible = true;
  } else {
    // Mode B: 'stress_only' -> tampil saat jari terdeteksi, tahap 2-4, hilang 3 dtk setelah tahap 5
    const activeStages = ['stabilizing', 'acquiring', 'calculating', 'reporting', 'simulation'].includes(state.phase);
    if ((state.connected || state.simulation) && (state.finger || state.simulation) && activeStages) {
      cancelPendingHide();
      state.cardVisible = true;
    } else if ((state.connected || state.simulation) && state.phase === 'waiting_for_removal') {
      if (!state.hideTimerId && state.cardVisible) {
        state.hideTimerId = setTimeout(() => {
          state.hideTimerId = null;
          if (state.displayMode === 'stress_only' && state.phase === 'waiting_for_removal') {
            state.cardVisible = false;
            applyCardVisibilityDom();
            updateRenderLoopState();
          }
        }, 3000);
      }
    } else {
      cancelPendingHide();
      state.cardVisible = false;
    }
  }

  applyCardVisibilityDom();

  // Status & BPM text
  let statusText = 'Belum terhubung';
  let bpmText = '-- BPM';

  if (state.statusOverride) {
    statusText = state.statusOverride;
    if (hasValidBpm()) bpmText = `${Math.round(state.bpm)} BPM`;
  } else if (!state.connected && !state.simulation) {
    statusText = 'Belum terhubung';
  } else if (!state.finger && !state.simulation) {
    statusText = 'Tempelkan jari pada sensor';
  } else if (state.phase === 'stabilizing') {
    statusText = 'Membaca sensor...';
  } else if (state.phase === 'acquiring') {
    if (hasValidBpm()) {
      statusText = state.simulation ? 'Simulasi aktif' : 'Detak terdeteksi';
      bpmText = `${state.bpm.toFixed(1)} BPM`;
    } else {
      statusText = 'Membaca sensor...';
    }
  } else if (state.phase === 'calculating' || state.phase === 'reporting') {
    statusText = 'Menghitung hasil...';
    if (hasValidBpm()) bpmText = `${state.bpm.toFixed(1)} BPM`;
  } else if (state.phase === 'waiting_for_removal') {
    if (hasValidBpm()) bpmText = `${state.bpm.toFixed(1)} BPM`;
    statusText = state.simulation
      ? 'Simulasi selesai'
      : (state.finger && state.displayMode === 'always'
        ? 'Pengukuran selesai · detak tetap dipantau'
        : 'Pengukuran selesai');
  } else {
    statusText = state.simulation ? 'Simulasi' : 'Menunggu pengukuran';
  }

  if (bpmEl) bpmEl.textContent = bpmText;
  if (statusEl) statusEl.textContent = statusText;
  if (cardEl) cardEl.classList.toggle('is-dimmed', state.displayMode === 'always' && (!state.finger && !state.simulation));

  updateRenderLoopState();
}

function applyCardVisibilityDom() {
  if (!cardEl) return;
  if (state.cardVisible) {
    cardEl.hidden = false;
    requestAnimationFrame(() => {
      if (state.cardVisible && cardEl) {
        cardEl.classList.add('is-visible');
        resizeRenderer();
      }
    });
  } else {
    cardEl.classList.remove('is-visible');
    cardEl.hidden = true;
  }
}

// ===== PUBLIC API =====
export function setFinger(ada) {
  const next = Boolean(ada);
  if (state.finger !== next) {
    state.finger = next;
    if (!next) {
      state.bpm = 0;
      state.isAnimatingBeat = false;
      gerakkanJantung(0, 0);
    }
  }
  updateVisibilityAndText();
}

export function setPhase(tahap) {
  state.phase = String(tahap || 'idle');
  state.statusOverride = '';
  if (state.phase === 'idle' || state.phase === 'disconnected') {
    state.bpm = 0;
    state.isAnimatingBeat = false;
    gerakkanJantung(0, 0);
  }
  updateVisibilityAndText();
}

export function setBPM(nilai) {
  const num = Number(nilai);
  state.bpm = Number.isFinite(num) && num >= 30 && num <= 200 ? num : 0;
  updateVisibilityAndText();
}

export function beat() {
  state.lastLiveBeatAt = performance.now();
  triggerSingleBeat();
}

export function setDisplayMode(mode) {
  state.displayMode = mode === 'always' ? 'always' : 'stress_only';
  updateVisibilityAndText();
}

export function setConnected(terhubung) {
  state.connected = Boolean(terhubung);
  if (!state.connected && !state.simulation) {
    state.finger = false;
    state.bpm = 0;
    state.phase = 'disconnected';
    state.isAnimatingBeat = false;
    gerakkanJantung(0, 0);
  }
  updateVisibilityAndText();
}

export function setSimulation(isSim) {
  state.simulation = Boolean(isSim);
  updateVisibilityAndText();
}

export function setThemeBackground(hexOrCss) {
  if (!hexOrCss) return;
  state.themeBg = hexOrCss.trim();
  if (renderer) renderer.setClearColor(new THREE.Color(state.themeBg));
  if (uniform) uniform.uLatar.value.set(state.themeBg);
}

export function setViewVisible(visible) {
  state.viewVisible = Boolean(visible);
  updateRenderLoopState();
}

export function setStatusMessage(msg) {
  state.statusOverride = msg || '';
  updateVisibilityAndText();
}

export function reset() {
  cancelPendingHide();
  state.connected = false;
  state.finger = false;
  state.phase = 'idle';
  state.bpm = 0;
  state.simulation = false;
  state.statusOverride = '';
  state.isAnimatingBeat = false;
  state.beatElapsed = 0;
  state.fallbackTimerAcc = 0;
  gerakkanJantung(0, 0);
  updateVisibilityAndText();
}

function bootstrapHeartModule() {
  try {
    initThree();
    updateVisibilityAndText();
  } catch (err) {
    const statusNode = document.getElementById('heartVisualStatus');
    if (statusNode) statusNode.textContent = `Visual 3D gagal dimuat: ${err.message}`;
  }

  document.addEventListener('visibilitychange', updateRenderLoopState);
}

const Heart3D = {
  setFinger,
  setPhase,
  setBPM,
  beat,
  setDisplayMode,
  setConnected,
  setSimulation,
  setThemeBackground,
  setViewVisible,
  setStatusMessage,
  reset
};

window.Heart3D = Heart3D;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapHeartModule);
} else {
  bootstrapHeartModule();
}

export default Heart3D;
