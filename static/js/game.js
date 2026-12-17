// STARLIGHT VANGUARD 3D — game loop, kontrol, musuh, Boss AI bertingkat, energi & Ultimate, sinkronisasi API.

import * as THREE from 'three';
import * as M from './models3d.js';
import { Audio } from './audio.js';
import { apiLokal } from './apilokal.js';

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;
const audio = new Audio();

// Bidang tempur (X-Z). Pemain di z positif (bawah layar), musuh datang dari z negatif.
const F = { xMax: 10.5, zTop: -36, zBottom: 18, pzMin: -4, pzMax: 11 };

// ============================================================ renderer & adegan
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03050d);
scene.fog = new THREE.FogExp2(0x03050d, 0.0055);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
camera.position.set(0, 17, 20);
const lookTarget = new THREE.Vector3(0, 0, -4);

scene.add(new THREE.HemisphereLight(0x9fb8ff, 0x1a0b2e, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.position.set(6, 14, 8);
scene.add(sun);
const rim = new THREE.DirectionalLight(0xb15cff, 1.4);
rim.position.set(-8, 4, -12);
scene.add(rim);

const stars = M.buildStarfield(1700);
scene.add(stars);
const nebula = M.buildNebula();
scene.add(nebula);
const asteroids = [];
for (let i = 0; i < 8; i++) {
  const a = M.buildAsteroid(rand(0.8, 2.2));
  a.position.set(rand(-30, 30), rand(-14, -6), rand(-120, 30));
  a.userData.spin = new THREE.Vector3(rand(-0.6, 0.6), rand(-0.6, 0.6), rand(-0.6, 0.6));
  scene.add(a);
  asteroids.push(a);
}

let camFactor = 1;
// Kamera acuan: pose tetap kamera tempur (tanpa guncangan). Dipakai untuk memetakan
// kursor ke bidang X-Z dan menghitung batas tepi jendela, supaya kursor = pesawat.
const camRef = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
const _fwd = new THREE.Vector3();
const _tmpV = new THREE.Vector3();
let _tanV = Math.tan(THREE.MathUtils.degToRad(27.5));
function poseTempur(target) {
  target.set(0, 17 * camFactor, 8 + 13 * camFactor);
  return target;
}
// Setengah lebar area terlihat di bidang y = 0 pada kedalaman z (kamera tidak menoleh ke samping).
function setengahLebar(z) {
  const d = _tmpV.set(0, 0, z).sub(camRef.position).dot(_fwd);
  return d * _tanV * camRef.aspect;
}
function hitungBatas() {
  poseTempur(camRef.position);
  camRef.aspect = camera.aspect;
  camRef.lookAt(0, 0, 0);
  camRef.updateProjectionMatrix();
  camRef.updateMatrixWorld();
  camRef.getWorldDirection(_fwd);
  _tanV = Math.tan(THREE.MathUtils.degToRad(camRef.fov / 2));
  // Batas bawah: sedikit di atas bar DASH/ULT
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(0, -0.8), camRef);
  const p = new THREE.Vector3();
  if (rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) F.pzMax = p.z - 1.4;
  // Musuh memakai lebar area tengah layar
  F.xMax = clamp(setengahLebar(-12) - 1, 9, 22);
}
let pointScale = 1;
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  // Layar sempit/portrait: kamera mundur supaya lebar arena tetap terlihat.
  camFactor = camera.aspect < 1.25 ? clamp(1.25 / camera.aspect, 1, 2.4) : 1;
  camera.updateProjectionMatrix();
  pointScale = renderer.getDrawingBufferSize(new THREE.Vector2()).y / 900;
  hitungBatas();
  particles.mat.uniforms.uScale.value = pointScale;
}

// ============================================================ partikel (1 draw call)
class Particles {
  constructor(max = 3000) {
    this.max = max;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.base = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.drag = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aColor', this.aCol);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aAlpha', this.aAlpha);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: M.glowTexture() }, uScale: { value: 1 } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        uniform float uScale; varying vec3 vC; varying float vA;
        void main() {
          vC = aColor; vA = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale * 300.0 / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uTex; varying vec3 vC; varying float vA;
        void main() { vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(vC * t.rgb, t.a * vA); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.geo = geo;
  }

  emit(x, y, z, count, color, o = {}) {
    const c = new THREE.Color(color);
    const speed = o.speed ?? 6, life = o.life ?? 0.7, size = o.size ?? 1;
    for (let k = 0; k < count && this.n < this.max; k++) {
      const i = this.n++;
      const a = Math.random() * TAU, u = Math.random() * 2 - 1;
      const s = speed * (0.35 + Math.random() * 0.65);
      const r = Math.sqrt(1 - u * u);
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = Math.cos(a) * r * s + (o.vx || 0);
      this.vel[i * 3 + 1] = u * s * (o.flat ? 0.25 : 1) + (o.vy || 0);
      this.vel[i * 3 + 2] = Math.sin(a) * r * s + (o.vz || 0);
      const jitter = o.jitter ?? 0.15;
      this.col[i * 3] = clamp(c.r + rand(-jitter, jitter), 0, 1);
      this.col[i * 3 + 1] = clamp(c.g + rand(-jitter, jitter), 0, 1);
      this.col[i * 3 + 2] = clamp(c.b + rand(-jitter, jitter), 0, 1);
      this.base[i] = size * rand(0.6, 1.3);
      this.maxLife[i] = this.life[i] = life * rand(0.6, 1.2);
      this.drag[i] = o.drag ?? 2.2;
    }
  }

  update(dt) {
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const j = --this.n;
        if (i !== j) {
          for (let k = 0; k < 3; k++) {
            this.pos[i * 3 + k] = this.pos[j * 3 + k];
            this.vel[i * 3 + k] = this.vel[j * 3 + k];
            this.col[i * 3 + k] = this.col[j * 3 + k];
          }
          this.base[i] = this.base[j]; this.life[i] = this.life[j];
          this.maxLife[i] = this.maxLife[j]; this.drag[i] = this.drag[j];
        }
        i--;
        continue;
      }
      const f = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= f; this.vel[i * 3 + 1] *= f; this.vel[i * 3 + 2] *= f;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = t;
      this.size[i] = this.base[i] * (0.35 + 0.65 * t);
    }
    this.geo.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = true;
  }
}
const particles = new Particles(3200);
scene.add(particles.points);

// ============================================================ peluru (InstancedMesh)
const _dummy = new THREE.Object3D();
const _warna = new THREE.Color();
class BulletPool {
  constructor(geo, mat, max, haloGeo = null, haloMat = null) {
    this.max = max;
    this.list = [];
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    if (haloGeo) {
      this.halo = new THREE.InstancedMesh(haloGeo, haloMat, max);
      this.halo.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.halo.frustumCulled = false;
      this.halo.count = 0;
      scene.add(this.halo);
    }
  }
  add(b) { if (this.list.length < this.max) this.list.push(b); }
  clear() { this.list.length = 0; }
  sync() {
    const L = this.list;
    for (let i = 0; i < L.length; i++) {
      const b = L[i];
      _dummy.position.set(b.x, 0.05, b.z);
      _dummy.rotation.set(0, Math.atan2(b.vx, b.vz), 0);
      _dummy.scale.setScalar(b.s || 1);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      _warna.setHex(b.color);
      if (this.halo) {
        this.halo.setMatrixAt(i, _dummy.matrix);
        this.halo.setColorAt(i, _warna);
      } else {
        this.mesh.setColorAt(i, _warna);
      }
    }
    this.mesh.count = L.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (this.halo) {
      this.halo.count = L.length;
      this.halo.instanceMatrix.needsUpdate = true;
      if (this.halo.instanceColor) this.halo.instanceColor.needsUpdate = true;
    }
  }
}
const additive = (opacity = 1) => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
const pBullets = new BulletPool(new THREE.BoxGeometry(0.16, 0.16, 1.1), additive(1), 500);
const eBullets = new BulletPool(new THREE.SphereGeometry(0.17, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), 900,
  new THREE.SphereGeometry(0.36, 10, 8), additive(0.6));

// ============================================================ status permainan
const S = {
  mode: 'loading', // loading | menu | play | pause | clear | over
  level: 1, score: 0, combo: 0, comboT: 0, comboMax: 1,
  levelCredits: 0, phase: 'waves', toSpawn: 0, spawnT: 0, phaseT: 0,
  shake: 0, time: 0, starSpeed: 16, autoFire: localStorage.getItem('sv3d_auto') !== '0',
  levelStartScore: 0, kills: 0,
};
let profile = null;
let catalog = null;
let hangarOpen = false;
let hangarTab = 'upgrades';

const enemies = [];
const pickups = [];
const missiles = [];
const effects = []; // objek {update(dt) -> bool}
let boss = null;

const P = {
  group: null, drones: [], x: 0, z: 8, vx: 0, vz: 0,
  hp: 4, maxHp: 4, shields: 0, invul: 0, dash: 0, dashCd: 0, dashDir: { x: 1, z: 0 }, roll: 0,
  fireT: 0, droneT: 0, energy: 0, ult: null, dead: false, deadT: 0, stats: null, lastDirX: 1,
};

function hitungStats(up) {
  return {
    cannon: up.cannon,
    maxHp: 3 + up.hull,
    speed: 12 + 1.6 * (up.engine - 1),
    dashCd: Math.max(0.9, 2.4 - 0.32 * (up.engine - 1)),
    shieldCap: up.shield_cap,
    magnetR: 2.6 + 1.3 * (up.magnet - 1),
    creditMult: 1 + 0.2 * (up.magnet - 1),
    wingman: up.wingman,
    fireRate: [0, 0.17, 0.16, 0.15, 0.14, 0.115][up.cannon],
  };
}

function profilBawaan(nama) {
  return {
    nama, credits: 0, high_score: 0, highest_level: 1,
    upgrades: { cannon: 1, hull: 1, engine: 1, shield_cap: 0, magnet: 1, wingman: 0 },
    unlocked_skins: ['vanguard'], skin: 'vanguard', unlocked_ultimates: ['hyperion'], equipped_ultimate: 'hyperion',
  };
}

// ============================================================ API
// Dua mode penyimpanan:
// - Server: Flask lokal (data/profiles.json & data/leaderboard.json).
// - Browser: hosting statis (GitHub Pages, dll.) atau server mati → localStorage pengunjung.
const HOST_LOKAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
let modeBrowser = !HOST_LOKAL || location.protocol === 'file:';

async function api(path, body) {
  if (!modeBrowser) {
    try {
      const res = await fetch(path, body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : undefined);
      if (!(res.headers.get('content-type') || '').includes('application/json')) throw new Error('bukan API');
      return await res.json();
    } catch (e) {
      modeBrowser = true;
      terapkanModeBrowser();
      toast('Server tidak terhubung: progres disimpan di browser ini.');
    }
  }
  return apiLokal(path, body);
}

function terapkanModeBrowser() {
  if (!modeBrowser) return;
  document.querySelectorAll('.lb-title').forEach((el) => { el.textContent = '🏆 Papan Skor Top 10 · perangkat ini'; });
  const k = document.getElementById('linkKlasik');
  if (k) k.classList.add('hidden'); // versi 2D butuh server Flask
}

function namaPilot() {
  const v = ($('pilotName').value || '').trim();
  return v || 'Pilot';
}

async function muatProfil() {
  const nama = namaPilot();
  localStorage.setItem('sv3d_pilot', nama);
  const r = await api(`/api/profile?nama=${encodeURIComponent(nama)}`);
  if (r.ok) {
    profile = r.profile;
    catalog = r.catalog;
  } else {
    profile = profile || profilBawaan(nama);
    toast(r.error);
  }
  bangunPesawat();
  renderMenuProfil();
  if (hangarOpen) renderHangar();
}

async function muatLeaderboard(el) {
  const r = await api('/api/leaderboard');
  const lb = r.ok ? r.leaderboard : [];
  el.innerHTML = lb.length
    ? lb.map((x, i) => `<li><span class="rk">${i + 1}</span><span class="nm">${esc(x.nama)}</span><span class="lv">Lv ${x.wave}</span><b>${x.skor.toLocaleString('id-ID')}</b></li>`).join('')
    : '<li class="empty">Belum ada skor. Jadilah yang pertama!</li>';
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ============================================================ pesawat pemain
function buang(obj) {
  if (!obj) return;
  scene.remove(obj);
  obj.traverse((o) => {
    if (o.isMesh && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.material && !o.material.userData?.shared) o.material.dispose();
  });
}

function bangunPesawat() {
  const prof = profile || profilBawaan(namaPilot());
  buang(P.group);
  P.drones.forEach(buang);
  P.stats = hitungStats(prof.upgrades);
  P.group = M.buildPlayerShip(prof.upgrades, prof.skin);
  scene.add(P.group);
  P.drones = [];
  for (let i = 0; i < P.stats.wingman; i++) {
    const d = M.buildDrone(prof.skin);
    d.userData.sisi = i === 0 ? -1 : 1;
    d.position.set(P.x + 1.9 * d.userData.sisi, 0, P.z + 0.6);
    scene.add(d);
    P.drones.push(d);
  }
}

// ============================================================ input
const keys = new Set();
const pointer = { active: false, x: 0, z: 0, down: false };
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const bidang = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const titik = new THREE.Vector3();

function arahkanPointer(e) {
  pointer.cx = e.clientX;
  pointer.cy = e.clientY;
  pointer.touch = e.pointerType === 'touch';
  pointer.active = true;
}

// Posisi kursor di bidang tempur (dipetakan lewat kamera acuan yang tidak berguncang).
function titikKursor() {
  const r = canvas.getBoundingClientRect();
  ndc.set(((pointer.cx - r.left) / r.width) * 2 - 1, -((pointer.cy - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camRef);
  if (!raycaster.ray.intersectPlane(bidang, titik)) return null;
  // Sentuhan: pesawat sedikit di atas jari supaya tidak tertutup.
  if (pointer.touch) titik.z -= 2.2;
  return titik;
}

window.addEventListener('pointermove', (e) => { if (S.mode === 'play') arahkanPointer(e); });
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (S.mode !== 'play') return;
  if (e.button !== 0) return; // klik kanan ditangani oleh contextmenu (Dash)
  arahkanPointer(e);
  pointer.down = true;
});
window.addEventListener('pointerup', () => { pointer.down = false; });
// Dash: klik kanan mouse / ketuk dua jari, atau ketuk trackpad dua kali (dblclick)
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); mulaiDash(); });
canvas.addEventListener('dblclick', (e) => { e.preventDefault(); mulaiDash(); });

window.addEventListener('keydown', (e) => {
  const diInput = e.target && e.target.tagName === 'INPUT';
  if (diInput) {
    if (e.code === 'Enter' && S.mode === 'menu') mulaiRun();
    return;
  }
  audio.unlock();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) pointer.active = false;
  if (e.code === 'Escape' && hangarOpen) { tutupHangar(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyR' && (S.mode === 'over' || S.mode === 'pause')) mulaiRun();
  if (S.mode !== 'play') return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') mulaiDash();
  if (e.code === 'Space' || e.code === 'KeyQ' || e.code === 'KeyF') aktifkanUltimate();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => { keys.clear(); if (S.mode === 'play') togglePause(); });

// ============================================================ pemain: gerak, tembak, dash
function updatePlayer(dt) {
  if (P.dead) return;
  const st = P.stats;
  let dx = 0, dz = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dz += 1;

  let tvx = 0, tvz = 0;
  let ikutKursor = false;
  const lim = Math.max(2, setengahLebar(P.z) - 1.2); // tepi jendela, dikurangi setengah badan pesawat
  if (dx || dz) {
    const l = Math.hypot(dx, dz);
    tvx = (dx / l) * st.speed;
    tvz = (dz / l) * st.speed;
  } else if (pointer.active) {
    const t = titikKursor();
    if (t) {
      ikutKursor = true;
      const nz = clamp(t.z, F.pzMin, F.pzMax);
      const nx = clamp(t.x, -Math.max(2, setengahLebar(nz) - 1.2), Math.max(2, setengahLebar(nz) - 1.2));
      tvx = (nx - P.x) / Math.max(dt, 1e-3);
      tvz = (nz - P.z) / Math.max(dt, 1e-3);
      P.x = nx;
      P.z = nz;
    }
  }
  if (Math.abs(tvx) > 0.5) P.lastDirX = Math.sign(tvx);

  if (P.dash > 0) {
    P.dash -= dt;
    if (!ikutKursor) { tvx = P.dashDir.x * 30; tvz = P.dashDir.z * 30; } // dengan mouse: posisi tetap di kursor
    particles.emit(P.x, 0, P.z + 0.6, 3, P.group.userData.skin.glow, { speed: 2, life: 0.35, size: 1.1 });
  }
  const resp = 1 - Math.exp(-dt * 14);
  P.vx += (tvx - P.vx) * resp;
  P.vz += (tvz - P.vz) * resp;
  if (!ikutKursor) {
    P.z = clamp(P.z + P.vz * dt, F.pzMin, F.pzMax);
    P.x = clamp(P.x + P.vx * dt, -lim, lim);
  }

  P.dashCd = Math.max(0, P.dashCd - dt);
  P.invul = Math.max(0, P.invul - dt);
  if (P.roll > 0) P.roll = Math.max(0, P.roll - dt * TAU * 2.4);

  // Tampilan: miring saat belok, barrel roll saat dash, berkedip saat kebal
  const g = P.group;
  g.position.set(P.x, 0, P.z);
  g.rotation.set(0, 0, 0);
  const body = g.userData.body;
  body.rotation.z = -clamp(P.vx / st.speed, -1.3, 1.3) * 0.55 - P.roll * (P.rollDir || 1);
  body.rotation.x = clamp(P.vz / st.speed, -1.3, 1.3) * 0.15;
  g.visible = P.invul <= 0 || P.dash > 0 || Math.floor(S.time * 18) % 2 === 0;
  g.userData.shield.visible = P.shields > 0;
  g.userData.shield.rotation.y += dt * 0.8;
  const siap = P.energy >= 100;
  g.userData.ultGlow.material.opacity = siap ? 0.45 + 0.35 * Math.sin(S.time * 8) : 0;
  for (const fl of g.userData.flames) {
    const k = fl.skala * (0.85 + Math.random() * 0.3) * (P.vz < -1 ? 1.35 : 1) * (P.dash > 0 ? 1.8 : 1);
    fl.api.scale.y = k;
    fl.api.position.z = 1.2 + 0.5 * k;
  }
  if (Math.random() < 0.6) particles.emit(P.x + rand(-0.35, 0.35), 0, P.z + 1.4, 1, g.userData.skin.glow, { speed: 1, vz: 9, life: 0.3, size: 0.8, drag: 1 });

  // Drone pendamping
  P.drones.forEach((d) => {
    const tx = P.x + 1.9 * d.userData.sisi, tz = P.z + 0.7;
    d.position.x += (tx - d.position.x) * (1 - Math.exp(-dt * 8));
    d.position.z += (tz - d.position.z) * (1 - Math.exp(-dt * 8));
    d.position.y = Math.sin(S.time * 3 + d.userData.sisi) * 0.15;
    d.userData.ring.rotation.z += dt * 4;
  });

  // Tembak
  P.fireT -= dt;
  const menembak = S.autoFire || pointer.down;
  if (menembak && P.fireT <= 0 && !(P.ult && P.ult.type === 'hyperion')) {
    tembak();
    P.fireT = st.fireRate;
  }
  P.droneT -= dt;
  if (menembak && P.drones.length && P.droneT <= 0) {
    P.drones.forEach((d) => pBullets.add({ x: d.position.x, z: d.position.z - 0.5, vx: 0, vz: -30, dmg: 0.7, color: 0x9ff6ff, s: 0.75 }));
    P.droneT = 0.26;
  }
}

const POLA_MERIAM = {
  1: [[0, 0]],
  2: [[-0.75, 0], [0.75, 0]],
  3: [[0, 0], [-0.75, -7], [0.75, 7]],
  4: [[-0.75, -2], [0.75, 2], [-1.15, -10], [1.15, 10]],
  5: [[0, 0], [-0.75, -5], [0.75, 5], [-1.15, -12], [1.15, 12]],
};
function tembak() {
  const lv = P.stats.cannon;
  const warna = P.group.userData.skin.glow;
  for (const [ox, deg] of POLA_MERIAM[lv]) {
    const a = (deg * Math.PI) / 180;
    pBullets.add({ x: P.x + ox, z: P.z - 1.3, vx: Math.sin(a) * 34, vz: -Math.cos(a) * 34, dmg: lv >= 5 ? 1.15 : 1, color: warna, s: lv >= 5 ? 1.15 : 1 });
  }
  if (lv >= 3) audio.plasma(); else audio.laser();
}

function mulaiDash() {
  if (S.mode !== 'play' || P.dead || P.dashCd > 0) return;
  let dx = 0, dz = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dz += 1;
  if (!dx && !dz) {
    if (Math.hypot(P.vx, P.vz) > 1.5) { dx = P.vx; dz = P.vz; } else dx = P.lastDirX;
  }
  const l = Math.hypot(dx, dz);
  P.dashDir = { x: dx / l, z: dz / l };
  P.rollDir = Math.abs(P.dashDir.x) > 0.2 ? Math.sign(P.dashDir.x) : P.lastDirX; // arah barrel roll
  P.dash = 0.22;
  P.invul = Math.max(P.invul, 0.45);
  P.dashCd = P.stats.dashCd;
  P.roll = TAU;
  audio.dash();
}

function lukaiPemain() {
  if (P.dead || P.invul > 0 || P.dash > 0) return;
  if (P.shields > 0) {
    P.shields--;
    P.invul = 1.0;
    audio.shieldHit();
    particles.emit(P.x, 0, P.z, 40, 0x49e3ff, { speed: 9, life: 0.5, size: 1.2, flat: true });
    return;
  }
  P.hp--;
  P.invul = 1.5;
  S.shake = Math.max(S.shake, 0.7);
  S.combo = 0;
  audio.hurt();
  particles.emit(P.x, 0, P.z, 45, 0xff5c8d, { speed: 10, life: 0.6, size: 1.3 });
  kilat('rgba(255,60,100,.35)');
  if (P.hp <= 0) pemainHancur();
}

function pemainHancur() {
  P.dead = true;
  P.deadT = 1.6;
  P.group.visible = false;
  P.drones.forEach((d) => (d.visible = false));
  particles.emit(P.x, 0, P.z, 220, 0xffc857, { speed: 18, life: 1.3, size: 2 });
  particles.emit(P.x, 0, P.z, 120, P.group.userData.skin.glow, { speed: 12, life: 1.1, size: 1.6 });
  audio.bossExplosion();
  S.shake = 1.2;
}

// ============================================================ musuh & gelombang
function tembakMusuh(x, z, sudut, speed, color = 0xff4d8d, s = 1) {
  eBullets.add({ x, z, vx: Math.sin(sudut) * speed, vz: Math.cos(sudut) * speed, color, s, r: 0.3 * s });
}
const sudutKePemain = (x, z) => Math.atan2(P.x - x, P.z - z);

const DATA_MUSUH = {
  scout: { skor: 100, koin: [1, 5] },
  striker: { skor: 220, koin: [2, 8] },
  heavy: { skor: 480, koin: [4, 12] },
};

function buatMusuh(tipe, x, z, extra = {}) {
  const L = S.level;
  const mesh = M.buildEnemy(tipe);
  scene.add(mesh);
  const hp = tipe === 'scout' ? 1 + Math.floor(L / 3) : tipe === 'striker' ? 3 + Math.floor(L / 2) : 8 + 2 * L;
  const e = {
    tipe, mesh, x, z, x0: x, vx: 0, vz: 0, hp, maxHp: hp, r: mesh.userData.radius, t: 0, phase: rand(0, TAU),
    fireT: rand(1.0, 2.2), targetZ: rand(-16, -6), flash: 0, ...extra,
  };
  if (tipe === 'scout') { e.vz = 7 + 0.55 * L; e.amp = rand(1, 2.5); }
  if (tipe === 'striker') e.vx = (Math.random() < 0.5 ? -1 : 1) * rand(2.5, 4);
  if (tipe === 'heavy') e.vz = 1.7 + 0.1 * L;
  mesh.position.set(x, 0, z);
  enemies.push(e);
  return e;
}

function spawnFormasi() {
  const L = S.level;
  const r = Math.random();
  const pHeavy = L >= 2 ? Math.min(0.32, 0.08 + 0.05 * L) : 0;
  const pStriker = Math.min(0.45, 0.24 + 0.04 * L);
  let n = 0;
  if (r < pHeavy) {
    buatMusuh('heavy', rand(-7, 7), F.zTop);
    n = 1;
  } else if (r < pHeavy + pStriker) {
    const k = L >= 3 ? 3 : 2;
    for (let i = 0; i < k; i++) buatMusuh('striker', -6 + (12 * i) / (k - 1) + rand(-1, 1), F.zTop - i * 1.5);
    n = k;
  } else {
    const k = 4 + Math.min(L, 3);
    const bentukV = Math.random() < 0.5;
    const pusat = rand(-4, 4);
    for (let i = 0; i < k; i++) {
      const off = i - (k - 1) / 2;
      buatMusuh('scout', clamp(pusat + off * 1.7, -F.xMax, F.xMax), F.zTop - (bentukV ? Math.abs(off) * 1.4 : 0) - (bentukV ? 0 : i * 0.3));
    }
    n = k;
  }
  S.toSpawn -= n;
}

function updateMusuh(dt) {
  const L = S.level;
  const pengali = Math.max(0.5, 1 - 0.07 * (L - 1));
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    e.t += dt;
    if (e.tipe === 'scout') {
      e.z += e.vz * dt;
      e.x = clamp(e.x0 + Math.sin(e.t * 2.2 + e.phase) * e.amp, -F.xMax - 1, F.xMax + 1);
      if (L >= 3 && e.z > -20 && e.z < P.z - 6) {
        e.fireT -= dt;
        if (e.fireT <= 0) { tembakMusuh(e.x, e.z + 0.6, sudutKePemain(e.x, e.z), 10, 0xff3366); e.fireT = rand(2.5, 4) * pengali; }
      }
    } else if (e.tipe === 'striker') {
      if (e.z < e.targetZ) e.z += 10 * dt;
      else {
        e.z += 0.9 * dt;
        e.x += e.vx * dt;
        if (Math.abs(e.x) > F.xMax - 1) { e.vx = -e.vx; e.x = clamp(e.x, -F.xMax + 1, F.xMax - 1); }
      }
      if (e.z > F.zTop + 6) {
        e.fireT -= dt;
        if (e.fireT <= 0) {
          tembakMusuh(e.x, e.z + 0.8, sudutKePemain(e.x, e.z), 9.5 + 0.4 * L, 0xffa040);
          if (L >= 4) tembakMusuh(e.x, e.z + 0.8, sudutKePemain(e.x, e.z) + 0.25, 9.5, 0xffa040);
          e.fireT = rand(1.4, 2.1) * pengali;
        }
      }
    } else {
      e.z += e.vz * dt;
      e.x += Math.sin(e.t * 0.8 + e.phase) * 1.2 * dt;
      if (e.z > F.zTop + 5) {
        e.fireT -= dt;
        if (e.fireT <= 0) {
          tembakMusuh(e.x - 0.75, e.z + 1, 0, 8, 0xb18cff, 1.2);
          tembakMusuh(e.x + 0.75, e.z + 1, 0, 8, 0xb18cff, 1.2);
          if (L >= 3) [-0.4, 0, 0.4].forEach((a) => tembakMusuh(e.x, e.z + 1, sudutKePemain(e.x, e.z) + a, 7.5, 0xd29bff));
          e.fireT = rand(1.8, 2.4) * pengali;
        }
      }
      e.mesh.userData.ring.rotation.z += dt * 1.5;
    }
    e.flash = Math.max(0, e.flash - dt);
    e.mesh.position.set(e.x, 0, e.z);
    e.mesh.rotation.z = Math.sin(e.t * 2 + e.phase) * 0.25;
    e.mesh.scale.setScalar(e.flash > 0 ? 1.18 : 1);

    // Tabrakan badan dengan pemain
    if (!P.dead && Math.hypot(e.x - P.x, e.z - P.z) < e.r + 0.55) {
      lukaiPemain();
      kenaiMusuh(e, 5);
    }
    if (e.z > F.zBottom || e.hp <= 0) {
      if (e.hp > 0) hapusMusuh(i);
    }
  }
}

function lepasGeo(obj) {
  scene.remove(obj);
  obj.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
}

function hapusMusuh(i) {
  lepasGeo(enemies[i].mesh);
  enemies.splice(i, 1);
}

function kenaiMusuh(e, dmg) {
  if (e.hp <= 0) return;
  e.hp -= dmg;
  e.flash = 0.06;
  isiEnergi(0.8);
  if (e.hp <= 0) {
    const data = DATA_MUSUH[e.tipe];
    S.combo++;
    S.comboT = 2.4;
    S.comboMax = Math.max(S.comboMax, S.combo);
    S.score += Math.round(data.skor * (1 + Math.min(S.combo, 20) * 0.1));
    S.kills++;
    isiEnergi(2);
    const besar = e.tipe === 'heavy' ? 1.6 : e.tipe === 'striker' ? 1.1 : 0.8;
    particles.emit(e.x, 0, e.z, Math.round(40 * besar), e.tipe === 'heavy' ? 0xb18cff : e.tipe === 'striker' ? 0xffa040 : 0xff4d6d, { speed: 9 * besar, life: 0.7, size: 1.3 * besar });
    particles.emit(e.x, 0, e.z, Math.round(18 * besar), 0xfff1b8, { speed: 5, life: 0.4, size: 1.8 });
    audio.explosion(besar);
    S.shake = Math.max(S.shake, 0.12 * besar);
    const [jml, nilai] = data.koin;
    for (let k = 0; k < jml; k++) jatuhkan('coin', e.x + rand(-0.6, 0.6), e.z + rand(-0.6, 0.6), nilai);
    if (Math.random() < 0.07) jatuhkan('energy', e.x, e.z);
    if (Math.random() < (e.tipe === 'heavy' ? 0.12 : 0.03)) jatuhkan('repair', e.x, e.z);
    const idx = enemies.indexOf(e);
    if (idx >= 0) hapusMusuh(idx);
  }
}

// ============================================================ pickup
function jatuhkan(jenis, x, z, nilai = 0) {
  const mesh = jenis === 'coin' ? M.buildCoin() : jenis === 'energy' ? M.buildEnergyCell() : M.buildRepair();
  mesh.position.set(x, 0, z);
  scene.add(mesh);
  pickups.push({ jenis, mesh, x, z, vx: rand(-3, 3), vz: rand(-3, 1), nilai, t: 0 });
}

function updatePickup(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.t += dt;
    const dx = P.x - p.x, dz = P.z - p.z;
    const d = Math.hypot(dx, dz);
    const radius = p.jenis === 'coin' ? P.stats.magnetR : 1.8;
    if (!P.dead && d < radius) {
      const tarik = 26 + 30 * (1 - d / radius);
      p.vx += (dx / d) * tarik * dt * 3;
      p.vz += (dz / d) * tarik * dt * 3;
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > tarik) { p.vx *= tarik / sp; p.vz *= tarik / sp; }
    } else {
      p.vx *= Math.max(0, 1 - dt * 2);
      p.vz += (3.5 - p.vz) * dt * 1.5;
    }
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.mesh.position.set(p.x, Math.sin(p.t * 4) * 0.15, p.z);
    p.mesh.userData.spin.rotation.y += dt * 4;
    if (!P.dead && d < 0.95) {
      ambilPickup(p);
      lepasGeo(p.mesh);
      pickups.splice(i, 1);
    } else if (p.z > F.zBottom) {
      lepasGeo(p.mesh);
      pickups.splice(i, 1);
    }
  }
}

function ambilPickup(p) {
  if (p.jenis === 'coin') {
    const v = Math.round(p.nilai * P.stats.creditMult);
    S.levelCredits += v;
    S.score += 10;
    audio.coin();
    particles.emit(p.x, 0, p.z, 6, 0xffc857, { speed: 3, life: 0.3, size: 0.8 });
  } else if (p.jenis === 'energy') {
    isiEnergi(25);
    audio.pickup();
    toast('⚡ Energy Cell +25%');
  } else {
    if (P.hp < P.maxHp) { P.hp++; toast('❤️ Repair +1 HP'); } else { S.score += 500; toast('❤️ HP penuh: +500 poin'); }
    audio.pickup();
  }
}

function isiEnergi(n) {
  if (P.dead || P.ult) return; // energi tidak terisi selama Ultimate berjalan
  const sebelum = P.energy;
  P.energy = Math.min(100, P.energy + n * (1 + Math.min(S.combo, 30) * 0.04));
  if (sebelum < 100 && P.energy >= 100) {
    audio.ready();
    toast('⚡ ULTIMATE READY — tekan SPASI');
  }
}

// ============================================================ boss
function mulaiBoss() {
  const L = S.level;
  const tier = Math.min(L, 5);
  const mesh = M.buildBoss(tier);
  scene.add(mesh);
  const dasar = [0, 150, 250, 370, 500, 650][tier];
  const skala = L > 5 ? 1 + 0.35 * (L - 5) : 1;
  boss = {
    mesh, tier, hp: dasar * skala, maxHp: dasar * skala, x: 0, z: -55, t: 0, masuk: true,
    r: mesh.userData.radius, timer: { a: 1.8, b: 2.6, c: 0, d: 6, e: 8.5, f: 4 }, spiral: 0, rage: false,
    lasers: [], fase: 0, faseT: 0, burst: 0, burstT: 0, mati: 0, ledakT: 0, flash: 0, sisiTurret: 0,
    spd: L > 5 ? 1 + 0.06 * (L - 5) : 1,
  };
  const info = mesh.userData.info;
  $('bossName').textContent = `${info.nama} · Level ${L}`;
  $('bossBar').classList.remove('hidden', 'rage');
}

function posTurret(i) {
  const t = boss.mesh.userData.turrets[i];
  return [boss.x + t.x, boss.z + t.z];
}

function kipas(x, z, n, lebar, speed, pusat, warna) {
  for (let i = 0; i < n; i++) {
    const a = pusat + (n === 1 ? 0 : -lebar / 2 + (lebar * i) / (n - 1));
    tembakMusuh(x, z, a, speed, warna);
  }
}

function cincin(x, z, n, speed, offset, warna) {
  for (let i = 0; i < n; i++) tembakMusuh(x, z, offset + (i / n) * TAU, speed, warna);
}

function mulaiLaser(a0, a1) {
  const mesh = M.buildSweepLaser();
  scene.add(mesh);
  boss.lasers.push({ mesh, t: 0, a0, a1, a: a0, state: 'warn' });
  audio.laserWarn();
}

function panggilMinion(n) {
  for (let i = 0; i < n; i++) {
    const e = buatMusuh(Math.random() < 0.7 ? 'striker' : 'scout', clamp(boss.x + rand(-5, 5), -F.xMax, F.xMax), boss.z + 2);
    e.targetZ = rand(-12, -4);
  }
}

function updateBoss(dt) {
  const b = boss;
  const ud = b.mesh.userData;
  b.t += dt;

  if (b.mati > 0) {
    // Rangkaian ledakan sebelum hancur total
    b.mati -= dt;
    b.ledakT -= dt;
    if (b.ledakT <= 0) {
      b.ledakT = 0.11;
      const ox = rand(-b.r, b.r), oz = rand(-b.r, b.r);
      particles.emit(b.x + ox, rand(0, 1), b.z + oz, 35, Math.random() < 0.5 ? ud.info.warna : 0xffc857, { speed: 10, life: 0.7, size: 1.8 });
      audio.explosion(1.2);
      S.shake = Math.max(S.shake, 0.4);
    }
    b.mesh.position.set(b.x + rand(-0.15, 0.15), -0.4 * (1 - b.mati / 1.8), b.z);
    b.mesh.rotation.z += dt * 0.6;
    if (b.mati <= 0) bossHancur();
    return;
  }

  const rageAktif = b.tier >= 5 && b.hp < b.maxHp * 0.5;
  if (rageAktif && !b.rage) {
    b.rage = true;
    ud.mCore.emissive.setHex(0xff1a3c);
    ud.mTrim.emissive.setHex(0xff1a3c);
    ud.halo.material.color.setHex(0xff1a3c);
    $('bossBar').classList.add('rage');
    banner('RAGE MODE', 'Inti Titan memerah — tempo serangan naik!', 'warn');
    audio.bossSiren();
  }
  const tempo = b.rage ? 1.5 : 1;

  // Gerak
  if (b.masuk) {
    b.z += (-16 - b.z) * Math.min(1, dt * 1.4);
    if (b.z > -17) b.masuk = false;
  } else {
    const jangkau = [0, 6, 5.5, 4.5, 5, 4][b.tier];
    b.x = Math.sin(b.t * 0.45 * tempo) * jangkau;
    b.z = -16 + Math.sin(b.t * 0.8) * 1.3;
  }
  b.mesh.position.set(b.x, 0, b.z);
  b.mesh.rotation.z = Math.cos(b.t * 0.45 * tempo) * 0.08;
  b.flash = Math.max(0, b.flash - dt);
  ud.mCore.emissiveIntensity = 2 + Math.sin(b.t * 6) * 0.6 + (b.flash > 0 ? 3 : 0);
  ud.rings.forEach((r, i) => {
    if (b.tier === 4) r.position.x = Math.sin(b.t * 2.2 - i * 0.7) * 0.35 * i;
    else r.rotation.z += dt * (0.8 + i * 0.4) * (i % 2 ? -1 : 1) * tempo;
  });

  // Laser sapu
  for (let i = b.lasers.length - 1; i >= 0; i--) {
    const l = b.lasers[i];
    l.t += dt;
    const [ox, oz] = [b.x, b.z + 2];
    const m = l.mesh, u = m.userData;
    m.position.set(ox, 0.08, oz);
    if (l.state === 'warn') {
      l.a = l.a0;
      u.warn.visible = true;
      u.beam.visible = u.inti.visible = false;
      u.warn.material.opacity = 0.2 + 0.25 * Math.abs(Math.sin(l.t * 14));
      m.scale.set(1.6, 1, 70);
      if (l.t > 1.15) { l.state = 'fire'; l.t = 0; audio.laserSweep(); }
    } else {
      const k = Math.min(1, l.t / 1.6);
      l.a = l.a0 + (l.a1 - l.a0) * (k * k * (3 - 2 * k));
      u.warn.visible = false;
      u.beam.visible = u.inti.visible = true;
      m.scale.set(1.6 + Math.sin(l.t * 40) * 0.15, 1, 70);
      u.inti.scale.x = 0.3;
      const dx = P.x - ox, dz = P.z - oz;
      const sx = Math.sin(l.a), sz = Math.cos(l.a);
      const sepanjang = dx * sx + dz * sz;
      const tegak = Math.abs(dx * sz - dz * sx);
      if (sepanjang > 0 && tegak < 0.85) lukaiPemain();
      if (Math.random() < 0.5) particles.emit(ox + sx * rand(2, 30), 0, oz + sz * rand(2, 30), 2, 0xff5577, { speed: 3, life: 0.3, size: 1 });
      if (l.t > 1.6) { buang(m); b.lasers.splice(i, 1); continue; }
    }
    m.rotation.y = l.a;
  }

  if (b.masuk) return;

  // Jadwal serangan per tingkat
  const T = b.timer;
  for (const k in T) T[k] -= dt * tempo;
  const sp = b.spd * (b.rage ? 1.2 : 1);
  const warna = ud.info.warna;
  const pusatX = b.x, pusatZ = b.z + 1.5;

  if (b.burst > 0) {
    b.burstT -= dt;
    if (b.burstT <= 0) {
      const [tx, tz] = posTurret(ud.turrets.length - 1);
      tembakMusuh(tx, tz, sudutKePemain(tx, tz), 12 * sp, 0xffffff);
      b.burst--;
      b.burstT = 0.11;
      audio.enemyShot();
    }
  }

  if (b.tier === 1) {
    if (T.a <= 0) { const [tx, tz] = posTurret(2); kipas(tx, tz, 5, 0.9, 8 * sp, 0, warna); T.a = 1.6; audio.enemyShot(); }
    if (T.b <= 0) { const [tx, tz] = posTurret(b.sisiTurret++ % 2); tembakMusuh(tx, tz, sudutKePemain(tx, tz), 10 * sp, 0xffd166); T.b = 1.1; }
  } else if (b.tier === 2) {
    if (T.a <= 0) {
      for (const i of [0, 1]) { const [tx, tz] = posTurret(i); kipas(tx, tz, 3, 0.7, 9 * sp, i === 0 ? 0.35 : -0.35, warna); }
      T.a = 1.3; audio.enemyShot();
    }
    if (T.b <= 0) { b.burst = 4; b.burstT = 0; T.b = 2.4; }
  } else if (b.tier === 3) {
    if (T.c <= 0) {
      for (let k = 0; k < 3; k++) tembakMusuh(pusatX, pusatZ, b.spiral + (k * TAU) / 3, 6.5 * sp, warna);
      b.spiral += 0.21;
      T.c = 0.085;
    }
    if (T.a <= 0) { cincin(pusatX, pusatZ, 18, 5 * sp, rand(0, 1), 0xff9ad5); T.a = 3.2; audio.enemyShot(); }
    if (T.b <= 0) { const [tx, tz] = posTurret(0); tembakMusuh(tx, tz, sudutKePemain(tx, tz), 11 * sp, 0xffffff); T.b = 1.7; }
  } else if (b.tier === 4) {
    if (T.a <= 0) { const [tx, tz] = posTurret(2); kipas(tx, tz, 7, 1.2, 8 * sp, 0, warna); T.a = 2.1; audio.enemyShot(); }
    if (T.b <= 0) { const [tx, tz] = posTurret(b.sisiTurret++ % 2); tembakMusuh(tx, tz, sudutKePemain(tx, tz), 11 * sp, 0xffffff); T.b = 1.5; }
    if (T.d <= 0 && !b.lasers.length) { const s = Math.random() < 0.5 ? 1 : -1; mulaiLaser(0.95 * s, -0.95 * s); T.d = 7; }
    if (T.e <= 0) { panggilMinion(2); T.e = 9; }
  } else {
    // Apex Titan: siklus 3 fase + cincin rutin
    b.faseT += dt * tempo;
    const durasi = [4, 4, 4.5][b.fase];
    if (b.faseT > durasi) { b.faseT = 0; b.fase = (b.fase + 1) % 3; if (b.fase === 2) T.d = 0; }
    if (b.fase === 0) {
      if (T.c <= 0) {
        for (let k = 0; k < 4; k++) tembakMusuh(pusatX, pusatZ, b.spiral + (k * TAU) / 4, 6.8 * sp, warna);
        b.spiral += 0.19;
        T.c = 0.09;
      }
    } else if (b.fase === 1) {
      if (T.a <= 0) { const [tx, tz] = posTurret(2); kipas(tx, tz, 9, 1.5, 8.5 * sp, 0, warna); T.a = 0.9; audio.enemyShot(); }
      if (T.b <= 0) { b.burst = 5; b.burstT = 0; T.b = 1.8; }
    } else {
      if (T.d <= 0 && !b.lasers.length) { mulaiLaser(1.0, 0.05); mulaiLaser(-1.0, -0.05); T.d = 99; }
      if (T.e <= 0) { panggilMinion(3); T.e = 10; }
    }
    if (T.f <= 0) { cincin(pusatX, pusatZ, 22, 5.5 * sp, rand(0, 1), 0xff9ad5); T.f = 4; }
  }

  // Bar HP boss
  $('bossFill').style.width = `${Math.max(0, (b.hp / b.maxHp) * 100)}%`;
}

function kenaiBoss(dmg, x, z) {
  if (!boss || boss.masuk || boss.mati > 0) return;
  boss.hp -= dmg;
  boss.flash = 0.05;
  isiEnergi(0.8);
  S.score += Math.round(dmg * 10);
  if (Math.random() < 0.35) particles.emit(x, 0.3, z, 3, 0xffe9a8, { speed: 4, life: 0.25, size: 0.9 });
  if (boss.hp <= 0) {
    boss.hp = 0;
    boss.mati = 1.8;
    boss.lasers.forEach((l) => buang(l.mesh));
    boss.lasers = [];
    // Semua peluru musuh lenyap jadi percikan
    eBullets.list.forEach((p) => particles.emit(p.x, 0, p.z, 1, 0xffffff, { speed: 2, life: 0.3, size: 0.7 }));
    eBullets.clear();
    audio.bossSiren();
  }
}

function bossHancur() {
  const b = boss;
  const ud = b.mesh.userData;
  particles.emit(b.x, 0, b.z, 400, ud.info.warna, { speed: 22, life: 1.6, size: 2.4 });
  particles.emit(b.x, 0, b.z, 250, 0xffffff, { speed: 14, life: 1.0, size: 2 });
  particles.emit(b.x, 0, b.z, 200, 0xffc857, { speed: 26, life: 1.4, size: 1.6, flat: true });
  gelombangKejut(b.x, b.z, ud.info.warna, 45, 1.2);
  audio.bossExplosion();
  kilat('rgba(255,255,255,.6)');
  S.shake = 1.4;
  S.score += 2500 * b.tier + 400 * (S.level - b.tier);
  const jml = 18 + 4 * b.tier;
  const nilai = 10 + 5 * b.tier;
  for (let i = 0; i < jml; i++) jatuhkan('coin', b.x + rand(-3, 3), b.z + rand(-3, 3), nilai);
  jatuhkan('energy', b.x, b.z);
  buang(b.mesh);
  boss = null;
  $('bossBar').classList.add('hidden');
  S.phase = 'done';
  S.phaseT = 2.6;
  enemies.slice().forEach((e) => kenaiMusuh(e, 999));
}

// ============================================================ ultimate
function aktifkanUltimate() {
  if (S.mode !== 'play' || P.dead || P.energy < 100 || P.ult) return;
  const jenis = (profile && profile.equipped_ultimate) || 'hyperion';
  const warna = P.group.userData.skin.glow;
  P.energy = 0;
  P.invul = Math.max(P.invul, 0.6);
  S.shake = Math.max(S.shake, 0.5);
  audio.ultimate();
  kilat('rgba(160,240,255,.35)');
  const nama = { hyperion: 'HYPERION BEAM', supernova: 'SUPERNOVA PULSE', orbital: 'ORBITAL SWARM' }[jenis];
  banner(nama, '', 'ult');

  if (jenis === 'hyperion') {
    const mesh = M.buildBeam(warna);
    scene.add(mesh);
    P.ult = { type: 'hyperion', t: 2.5, mesh };
  } else if (jenis === 'supernova') {
    P.ult = { type: 'supernova', t: 0.9 };
    eBullets.list.forEach((p) => particles.emit(p.x, 0, p.z, 2, 0xffffff, { speed: 3, life: 0.4, size: 0.8 }));
    eBullets.clear();
    enemies.slice().forEach((e) => kenaiMusuh(e, 8));
    if (boss) kenaiBoss(55, boss.x, boss.z);
    gelombangKejut(P.x, P.z, warna, 42, 0.9);
    setTimeout(() => gelombangKejut(P.x, P.z, 0xffffff, 30, 0.7), 150);
    particles.emit(P.x, 0, P.z, 160, warna, { speed: 30, life: 0.9, size: 1.6, flat: true });
  } else {
    P.ult = { type: 'orbital', t: 1.0, diluncurkan: 0, jeda: 0 };
  }
}

function gelombangKejut(x, z, warna, radius, durasi) {
  const m = M.buildShockRing(warna);
  m.position.set(x, 0.1, z);
  scene.add(m);
  let t = 0;
  effects.push({
    update(dt) {
      t += dt;
      const k = t / durasi;
      const s = 0.5 + radius * (1 - Math.pow(1 - k, 3));
      m.scale.set(s, s, s);
      m.material.opacity = 0.9 * (1 - k);
      if (k >= 1) { buang(m); return false; }
      return true;
    },
  });
}

function targetTerdekat(x, z) {
  let best = null, bd = Infinity;
  if (boss && !boss.masuk && boss.mati <= 0) { best = boss; bd = Math.hypot(boss.x - x, boss.z - z) * 0.6; }
  for (const e of enemies) {
    if (e.z < F.zTop + 2) continue;
    const d = Math.hypot(e.x - x, e.z - z);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

function updateUltimate(dt) {
  const u = P.ult;
  if (u) {
    u.t -= dt;
    if (u.type === 'hyperion') {
      const panjang = P.z - F.zTop + 10;
      const m = u.mesh;
      m.position.set(P.x, 0.1, P.z - 1.4);
      const lebar = 1 + Math.sin(S.time * 50) * 0.08;
      m.userData.luar.scale.set(lebar, panjang, lebar);
      m.userData.inti.scale.set(1, panjang, 1);
      m.userData.pangkal.scale.setScalar(5 + Math.sin(S.time * 30));
      const pudar = Math.min(1, u.t / 0.3);
      m.userData.luar.material.opacity = 0.45 * pudar;
      m.userData.inti.material.opacity = 0.95 * pudar;
      for (const e of enemies.slice()) if (e.z < P.z && Math.abs(e.x - P.x) < 1.3 + e.r * 0.5) {
        kenaiMusuh(e, 30 * dt);
        if (Math.random() < 0.3) particles.emit(e.x, 0, e.z, 2, 0xffffff, { speed: 5, life: 0.3 });
      }
      if (boss && Math.abs(boss.x - P.x) < 1.3 + boss.r * 0.6) {
        kenaiBoss(28 * dt, P.x, boss.z + boss.r);
        particles.emit(P.x, 0.3, boss.z + boss.r * 0.6, 3, P.group.userData.skin.glow, { speed: 8, life: 0.4, size: 1.2 });
      }
      eBullets.list = eBullets.list.filter((b) => !(b.z < P.z && Math.abs(b.x - P.x) < 1.6));
      S.shake = Math.max(S.shake, 0.15);
      if (u.t <= 0) { buang(m); P.ult = null; }
    } else if (u.type === 'orbital') {
      u.jeda -= dt;
      while (u.diluncurkan < 16 && u.jeda <= 0) {
        const sisi = u.diluncurkan % 2 ? 1 : -1;
        const mesh = M.buildMissile(P.group.userData.skin.glow);
        scene.add(mesh);
        missiles.push({ mesh, x: P.x + sisi * 0.8, z: P.z, vx: sisi * rand(8, 14), vz: rand(-2, 4), t: 0, target: null });
        u.diluncurkan++;
        u.jeda += 0.06;
        audio.laser();
      }
      if (u.t <= 0 && u.diluncurkan >= 16) P.ult = null;
    } else if (u.t <= 0) {
      P.ult = null;
    }
  }

  // Homing missile
  for (let i = missiles.length - 1; i >= 0; i--) {
    const m = missiles[i];
    m.t += dt;
    if (!m.target || (m.target !== boss && m.target.hp <= 0) || (m.target === boss && !boss)) m.target = targetTerdekat(m.x, m.z);
    const speed = Math.min(30, 10 + m.t * 40);
    if (m.target && m.t > 0.15) {
      const tx = m.target.x, tz = m.target.z;
      const ang = Math.atan2(tx - m.x, tz - m.z);
      const cur = Math.atan2(m.vx, m.vz);
      let d = ang - cur;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      const baru = cur + clamp(d, -7 * dt, 7 * dt);
      m.vx = Math.sin(baru) * speed;
      m.vz = Math.cos(baru) * speed;
    } else if (!m.target) {
      m.vz -= 30 * dt;
    }
    m.x += m.vx * dt;
    m.z += m.vz * dt;
    m.mesh.position.set(m.x, 0.2, m.z);
    m.mesh.rotation.y = Math.atan2(-m.vx, -m.vz);
    particles.emit(m.x, 0.2, m.z, 1, P.group.userData.skin.glow, { speed: 0.5, life: 0.35, size: 0.9 });
    let kena = false;
    if (m.target === boss && boss && Math.hypot(boss.x - m.x, boss.z - m.z) < boss.r) { kenaiBoss(7, m.x, m.z); kena = true; }
    else if (m.target && m.target !== boss && Math.hypot(m.target.x - m.x, m.target.z - m.z) < m.target.r + 0.3) { kenaiMusuh(m.target, 6); kena = true; }
    if (kena || m.t > 4 || m.z < F.zTop - 10 || Math.abs(m.x) > F.xMax + 14) {
      if (kena) { particles.emit(m.x, 0, m.z, 25, 0xffc857, { speed: 8, life: 0.5, size: 1.3 }); audio.explosion(0.7); }
      buang(m.mesh);
      missiles.splice(i, 1);
    }
  }
}

// ============================================================ peluru: gerak & tabrakan
function updatePeluru(dt) {
  const pl = pBullets.list;
  for (let i = pl.length - 1; i >= 0; i--) {
    const b = pl[i];
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    let kena = false;
    for (const e of enemies) {
      if (Math.abs(e.x - b.x) < e.r + 0.15 && Math.abs(e.z - b.z) < e.r + 0.5) {
        kenaiMusuh(e, b.dmg);
        particles.emit(b.x, 0, b.z, 3, 0xffffff, { speed: 4, life: 0.2, size: 0.7 });
        audio.hit();
        kena = true;
        break;
      }
    }
    if (!kena && boss && Math.hypot(boss.x - b.x, boss.z - b.z) < boss.r) { kenaiBoss(b.dmg, b.x, b.z); kena = true; }
    if (kena || b.z < F.zTop - 8 || Math.abs(b.x) > F.xMax + 10) pl.splice(i, 1);
  }

  const el = eBullets.list;
  for (let i = el.length - 1; i >= 0; i--) {
    const b = el[i];
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    if (!P.dead && Math.hypot(b.x - P.x, b.z - P.z) < 0.5 + b.r) {
      if (P.invul <= 0 && P.dash <= 0) { lukaiPemain(); el.splice(i, 1); continue; }
    }
    if (b.z > F.zBottom || b.z < F.zTop - 14 || Math.abs(b.x) > F.xMax + 10) el.splice(i, 1);
  }
}

// ============================================================ alur level
function bersihkanArena() {
  enemies.forEach((e) => lepasGeo(e.mesh));
  enemies.length = 0;
  pickups.forEach((p) => lepasGeo(p.mesh));
  pickups.length = 0;
  missiles.forEach((m) => buang(m.mesh));
  missiles.length = 0;
  if (boss) { boss.lasers.forEach((l) => buang(l.mesh)); buang(boss.mesh); boss = null; }
  if (P.ult && P.ult.mesh) buang(P.ult.mesh);
  P.ult = null;
  pBullets.clear();
  eBullets.clear();
  $('bossBar').classList.add('hidden');
}

function mulaiRun() {
  audio.unlock();
  audio.startMusic();
  sembunyikanSemuaOverlay();
  tutupHangar(true);
  S.level = 1;
  S.score = 0;
  S.comboMax = 1;
  S.kills = 0;
  P.energy = 0;
  bangunPesawat();
  P.hp = P.maxHp = P.stats.maxHp;
  mulaiLevel();
}

function mulaiLevel() {
  bersihkanArena();
  bangunPesawat();
  const st = P.stats;
  P.maxHp = st.maxHp;
  P.hp = clamp(P.hp, 1, P.maxHp);
  P.shields = st.shieldCap;
  P.x = 0; P.z = 8; P.vx = P.vz = 0;
  P.dead = false;
  P.invul = 1.2;
  P.dash = 0; P.dashCd = 0; P.roll = 0;
  P.group.visible = true;
  S.combo = 0;
  S.levelCredits = 0;
  S.levelStartScore = S.score;
  S.phase = 'waves';
  S.toSpawn = 20 + 6 * S.level;
  S.spawnT = 1.8;
  S.mode = 'play';
  $('hud').classList.remove('hidden');
  const tier = Math.min(S.level, 5);
  banner(`LEVEL ${S.level}`, `Boss: ${M.BOSS_INFO[tier].nama}`, 'level');
}

function updateAlurLevel(dt) {
  if (S.phase === 'waves') {
    S.spawnT -= dt;
    if (S.toSpawn > 0 && S.spawnT <= 0) {
      spawnFormasi();
      S.spawnT = Math.max(0.9, 2.3 - 0.15 * S.level) * rand(0.8, 1.2);
    }
    if (S.toSpawn <= 0 && enemies.length === 0) {
      S.phase = 'warn';
      S.phaseT = 3.2;
      banner('⚠️ BOSS APPROACHING', M.BOSS_INFO[Math.min(S.level, 5)].nama, 'warn');
      audio.bossSiren();
    }
  } else if (S.phase === 'warn') {
    S.phaseT -= dt;
    if (S.phaseT <= 0) { S.phase = 'boss'; mulaiBoss(); }
  } else if (S.phase === 'boss') {
    if (boss) updateBoss(dt);
  } else if (S.phase === 'done') {
    S.phaseT -= dt;
    if (S.phaseT <= 0) levelSelesai();
  }
}

async function levelSelesai() {
  // Koin yang tersisa otomatis tersedot
  pickups.forEach((p) => { if (p.jenis === 'coin') S.levelCredits += Math.round(p.nilai * P.stats.creditMult); });
  const bonus = 100 + 60 * S.level + (P.hp === P.maxHp ? 150 : 0);
  S.levelCredits += bonus;
  const dapat = S.levelCredits;
  bersihkanArena();
  S.mode = 'clear';
  audio.levelClear();
  $('clearTitle').textContent = `LEVEL ${S.level} CLEAR!`;
  $('clearStats').innerHTML = statHtml([
    ['Skor', S.score.toLocaleString('id-ID')],
    ['Kredit level ini', `🪙 ${dapat.toLocaleString('id-ID')}`],
    ['Bonus level', `🪙 ${bonus}${P.hp === P.maxHp ? ' · HP penuh' : ''}`],
    ['Combo maks', `x${S.comboMax}`],
  ]);
  $('btnNext').textContent = `Lanjut ke Level ${S.level + 1} ▶`;
  tampilkanOverlay('ovClear');
  await simpanReward(dapat);
  renderMenuProfil();
}

async function simpanReward(kredit) {
  const r = await api('/api/profile/reward', { nama: namaPilot(), credits: kredit, score: S.score, level: S.level });
  if (r.ok) {
    profile = r.profile;
    S.levelCredits = 0;
    if (kredit > 0) toast(`🪙 +${kredit} kredit tersimpan · total ${profile.credits.toLocaleString('id-ID')}`);
  } else {
    if (profile) profile.credits += kredit;
    S.levelCredits = 0;
    toast(r.error || 'Gagal menyimpan kredit.');
  }
}

async function gameOver() {
  S.mode = 'over';
  const kredit = S.levelCredits;
  $('overStats').innerHTML = statHtml([
    ['Skor akhir', S.score.toLocaleString('id-ID')],
    ['Level dicapai', S.level],
    ['Musuh dihancurkan', S.kills],
    ['Combo maks', `x${S.comboMax}`],
    ['Kredit diselamatkan', `🪙 ${kredit.toLocaleString('id-ID')}`],
  ]);
  tampilkanOverlay('ovOver');
  await simpanReward(kredit);
  await api('/api/leaderboard', { nama: namaPilot(), skor: S.score, wave: S.level, combo_maks: Math.max(1, S.comboMax) });
  await muatLeaderboard($('overLb'));
  renderMenuProfil();
}

function togglePause() {
  if (hangarOpen) return;
  if (S.mode === 'play') {
    S.mode = 'pause';
    tampilkanOverlay('ovPause');
    audio.stopMusic();
  } else if (S.mode === 'pause') {
    S.mode = 'play';
    sembunyikanSemuaOverlay();
    audio.startMusic();
  }
}

// ============================================================ UI: overlay, HUD, banner
const OVERLAYS = ['ovMenu', 'ovPause', 'ovClear', 'ovOver'];
function tampilkanOverlay(id) { OVERLAYS.forEach((o) => $(o).classList.toggle('hidden', o !== id)); }
function sembunyikanSemuaOverlay() { OVERLAYS.forEach((o) => $(o).classList.add('hidden')); }
const statHtml = (rows) => rows.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');

let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function banner(judul, sub = '', cls = '') {
  const el = $('banner');
  el.className = `banner ${cls}`;
  el.innerHTML = `<div class="b-title">${judul}</div>${sub ? `<div class="b-sub">${sub}</div>` : ''}`;
  void el.offsetWidth; // restart animasi CSS
  el.classList.add('show');
}

function kilat(warna) {
  const el = $('flash');
  el.style.background = warna;
  el.classList.remove('go');
  void el.offsetWidth;
  el.classList.add('go');
}

function renderMenuProfil() {
  if (!profile) return;
  $('menuProfile').innerHTML = statHtml([
    ['Kredit', `🪙 ${profile.credits.toLocaleString('id-ID')}`],
    ['Skor tertinggi', profile.high_score.toLocaleString('id-ID')],
    ['Level tertinggi', profile.highest_level],
    ['Ultimate', (catalog?.ultimates[profile.equipped_ultimate]?.nama) || profile.equipped_ultimate],
  ]);
}

const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function setHtml(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).innerHTML = v; } }

function updateHUD() {
  setText('hScore', S.score.toLocaleString('id-ID'));
  setText('hLevel', S.level);
  setText('hCredits', ((profile ? profile.credits : 0) + S.levelCredits).toLocaleString('id-ID'));
  setText('hCombo', S.combo > 1 ? `x${S.combo}` : '—');
  let hp = '';
  for (let i = 0; i < P.maxHp; i++) hp += `<i class="seg${i < P.hp ? ' on' : ''}"></i>`;
  for (let i = 0; i < P.shields; i++) hp += '<i class="seg sh"></i>';
  setHtml('hHp', hp);
  const e = Math.floor(P.energy);
  $('ultFill').style.width = `${e}%`;
  setText('ultLabel', e >= 100 ? 'ULTIMATE READY · SPASI' : `ENERGI ${e}%`);
  $('ultBox').classList.toggle('ready', e >= 100);
  const dashPct = P.stats ? 100 * (1 - P.dashCd / P.stats.dashCd) : 100;
  $('dashFill').style.width = `${dashPct}%`;
  $('dashBox').classList.toggle('ready', P.dashCd <= 0);
}

// ============================================================ Hangar Shop
function bukaHangar() {
  audio.unlock();
  if (!profile) return;
  hangarOpen = true;
  if (S.mode !== 'menu') bersihkanArena();
  $('hangar').classList.remove('hidden');
  document.body.classList.add('hangar-open');
  renderHangar();
}

function tutupHangar(diam = false) {
  if (!hangarOpen) return;
  hangarOpen = false;
  if (P.group) P.group.position.set(P.x, 0, P.z);
  $('hangar').classList.add('hidden');
  document.body.classList.remove('hangar-open');
  if (!diam) renderMenuProfil();
}

function renderHangar() {
  if (!profile || !catalog) {
    $('hangarList').innerHTML = '<p class="muted">Katalog belum termuat. Pastikan server Flask berjalan.</p>';
    return;
  }
  $('hangarCredits').textContent = profile.credits.toLocaleString('id-ID');
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === hangarTab));
  let html = '';
  if (hangarTab === 'upgrades') {
    for (const [key, info] of Object.entries(catalog.upgrades)) {
      const lv = profile.upgrades[key];
      const max = lv >= info.maks;
      const harga = max ? 0 : info.biaya[lv - info.min];
      let pips = '';
      for (let i = info.min + 1; i <= info.maks; i++) pips += `<i class="${i <= lv ? 'on' : ''}"></i>`;
      html += `<div class="item">
        <div class="it-main"><div class="it-name">${info.nama} <span class="lvl">Lv ${lv}/${info.maks}</span></div>
        <div class="it-info">${info.info}</div><div class="pips">${pips}</div></div>
        ${max ? '<button class="btn small ghost" disabled>MAX</button>'
          : `<button class="btn small${profile.credits < harga ? ' poor' : ''}" data-buy="upgrade:${key}">🪙 ${harga.toLocaleString('id-ID')}</button>`}
      </div>`;
    }
  } else {
    const isSkin = hangarTab === 'skins';
    const kat = isSkin ? catalog.skins : catalog.ultimates;
    const dimiliki = isSkin ? profile.unlocked_skins : profile.unlocked_ultimates;
    const dipakai = isSkin ? profile.skin : profile.equipped_ultimate;
    const jenis = isSkin ? 'skin' : 'ultimate';
    for (const [key, info] of Object.entries(kat)) {
      const punya = dimiliki.includes(key);
      const sw = isSkin ? `<span class="swatch" style="--a:#${M.SKINS[key].hull.toString(16).padStart(6, '0')};--b:#${M.SKINS[key].accent.toString(16).padStart(6, '0')}"></span>` : '';
      let tombol;
      if (dipakai === key) tombol = '<button class="btn small ghost" disabled>✓ Dipakai</button>';
      else if (punya) tombol = `<button class="btn small alt" data-equip="${jenis}:${key}">Pakai</button>`;
      else tombol = `<button class="btn small${profile.credits < info.harga ? ' poor' : ''}" data-buy="${jenis}:${key}">🪙 ${info.harga.toLocaleString('id-ID')}</button>`;
      html += `<div class="item">${sw}<div class="it-main"><div class="it-name">${info.nama}</div><div class="it-info">${info.info}</div></div>${tombol}</div>`;
    }
  }
  $('hangarList').innerHTML = html;
}

async function transaksi(path, jenis, item) {
  const r = await api(path, { nama: namaPilot(), kind: jenis, item });
  if (r.ok) {
    profile = r.profile;
    audio.chime();
    bangunPesawat();
    if (hangarOpen) P.group.position.set(0, 0, 0);
    particles.emit(0, 0, 0, 60, P.group.userData.skin.glow, { speed: 6, life: 0.8, size: 1.2 });
    toast(path.endsWith('buy') ? `✨ Terpasang! Sisa 🪙 ${profile.credits.toLocaleString('id-ID')}` : '✓ Dipakai');
  } else {
    audio.error();
    toast(r.error || 'Transaksi gagal.');
  }
  renderHangar();
  renderMenuProfil();
}

$('hangarList').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.buy) { const [j, i] = b.dataset.buy.split(':'); transaksi('/api/shop/buy', j, i); }
  if (b.dataset.equip) { const [j, i] = b.dataset.equip.split(':'); transaksi('/api/shop/equip', j, i); }
});
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { hangarTab = t.dataset.tab; renderHangar(); }));

// ============================================================ tombol UI
$('btnStart').addEventListener('click', () => mulaiRun());
$('btnHangarMenu').addEventListener('click', bukaHangar);
$('btnHangarClear').addEventListener('click', bukaHangar);
$('btnHangarOver').addEventListener('click', bukaHangar);
$('btnCloseHangar').addEventListener('click', () => tutupHangar());
$('btnNext').addEventListener('click', () => {
  tutupHangar(true);
  sembunyikanSemuaOverlay();
  const hpLama = P.hp;
  S.level++;
  bangunPesawat();
  P.hp = Math.min(hitungStats(profile.upgrades).maxHp, hpLama + 2);
  mulaiLevel();
});
$('btnRetry').addEventListener('click', () => mulaiRun());
$('btnMenuOver').addEventListener('click', keMenu);
$('btnQuit').addEventListener('click', async () => {
  // Keluar dari jeda: kredit level berjalan tetap diselamatkan
  const kredit = S.levelCredits;
  keMenu();
  if (kredit > 0) await simpanReward(kredit);
  renderMenuProfil();
});
$('btnResume').addEventListener('click', togglePause);
$('btnPause').addEventListener('click', togglePause);
$('btnUlt').addEventListener('click', aktifkanUltimate);
$('btnDash').addEventListener('click', mulaiDash);
$('btnAuto').addEventListener('click', () => {
  S.autoFire = !S.autoFire;
  localStorage.setItem('sv3d_auto', S.autoFire ? '1' : '0');
  segarkanToggle();
});
$('btnMute').addEventListener('click', () => { audio.unlock(); audio.setMuted(!audio.muted); segarkanToggle(); });
$('btnMusic').addEventListener('click', () => { audio.unlock(); audio.setMusic(!audio.musicOn); segarkanToggle(); });
$('pilotName').addEventListener('change', muatProfil);

function segarkanToggle() {
  $('btnAuto').textContent = `Auto: ${S.autoFire ? 'ON' : 'OFF'}`;
  $('btnMute').textContent = audio.muted ? '🔇' : '🔊';
  $('btnMusic').textContent = audio.musicOn ? '🎵 ON' : '🎵 OFF';
}

function keMenu() {
  bersihkanArena();
  tutupHangar(true);
  S.mode = 'menu';
  S.levelCredits = 0;
  P.dead = false;
  bangunPesawat();
  $('hud').classList.add('hidden');
  tampilkanOverlay('ovMenu');
  muatLeaderboard($('lbList'));
}

// ============================================================ latar & kamera
function updateLatar(dt) {
  const target = S.phase === 'warn' && S.mode === 'play' ? 75 : S.mode === 'play' ? 18 : 7;
  S.starSpeed += (target - S.starSpeed) * Math.min(1, dt * 2);
  const pos = stars.geometry.attributes.position;
  const arr = pos.array;
  for (let i = 2; i < arr.length; i += 3) {
    arr[i] += S.starSpeed * dt;
    if (arr[i] > 50) arr[i] -= 220;
  }
  pos.needsUpdate = true;
  nebula.children.forEach((n) => {
    n.position.z += S.starSpeed * 0.08 * dt;
    if (n.position.z > 60) n.position.z -= 300;
  });
  asteroids.forEach((a) => {
    a.position.z += S.starSpeed * 0.45 * dt;
    a.rotation.x += a.userData.spin.x * dt;
    a.rotation.y += a.userData.spin.y * dt;
    if (a.position.z > 35) { a.position.z = rand(-140, -100); a.position.x = rand(-30, 30); }
  });
}

const _camPos = new THREE.Vector3();
// Seret mouse/jari di layar pamer (Menu & Hangar) untuk memutar pesawat
const putarPamer = { sudut: 0, seret: false, x0: 0, a0: 0 };
const pamer = { aktif: false, a: 0, r: 8, y: 3 };
canvas.addEventListener('pointerdown', (e) => {
  if (S.mode === 'play' && !hangarOpen) return;
  putarPamer.seret = true;
  putarPamer.x0 = e.clientX;
  putarPamer.a0 = putarPamer.sudut;
});
window.addEventListener('pointermove', (e) => {
  if (putarPamer.seret) putarPamer.sudut = putarPamer.a0 - (e.clientX - putarPamer.x0) * 0.008;
});
window.addEventListener('pointerup', () => { putarPamer.seret = false; });

function updateKamera(dt) {
  const showcase = S.mode === 'menu' || S.mode === 'loading' || hangarOpen;
  if (showcase) {
    // Putaran hangar: pesawat dipamerkan di tengah
    P.group.position.set(0, Math.sin(S.time * 1.4) * 0.15, 0);
    P.group.visible = true;
    P.group.rotation.y = 0;
    P.group.userData.body.rotation.set(0, 0, Math.sin(S.time * 0.9) * 0.12);
    P.group.userData.shield.visible = false;
    P.drones.forEach((d, i) => {
      d.visible = true;
      d.position.set((i ? 1 : -1) * 2.2, 0.3 + Math.sin(S.time * 2 + i) * 0.2, 0.9);
      d.userData.ring.rotation.z += dt * 3;
    });
    // Sudut pamer 3/4 depan yang diam (bergoyang halus), bisa diputar dengan seret mouse
    const sudut = Math.PI - 0.75 + putarPamer.sudut + Math.sin(S.time * 0.5) * 0.06;
    const jarak = (hangarOpen ? 6.2 : 7.5) * Math.min(camFactor, 1.6);
    const geserX = hangarOpen && camera.aspect > 1.1 ? 2.2 : 0;
    // Bergerak di lintasan melingkar (sudut, jarak, tinggi), bukan garis lurus,
    // supaya transisi ke layar pamer tidak menyapu melewati samping pesawat.
    if (!pamer.aktif) {
      const c = camera.position;
      pamer.aktif = true;
      pamer.a = Math.atan2(c.x, c.z);
      pamer.r = Math.max(4, Math.hypot(c.x, c.z));
      pamer.y = c.y;
    }
    const k = 1 - Math.exp(-dt * 4);
    let selisih = sudut - pamer.a;
    while (selisih > Math.PI) selisih -= TAU;
    while (selisih < -Math.PI) selisih += TAU;
    pamer.a += selisih * k;
    pamer.r += (jarak - pamer.r) * k;
    pamer.y += (2.6 - pamer.y) * k;
    camera.position.set(Math.sin(pamer.a) * pamer.r, pamer.y, Math.cos(pamer.a) * pamer.r);
    lookTarget.lerp(new THREE.Vector3(0, 0, 0), 1 - Math.exp(-dt * 4));
    camera.lookAt(lookTarget);
    if (geserX) camera.translateX(geserX);
    for (const fl of P.group.userData.flames) fl.api.scale.y = fl.skala * (0.9 + Math.random() * 0.2);
    return;
  }
  pamer.aktif = false;
  poseTempur(_camPos);
  camera.position.lerp(_camPos, 1 - Math.exp(-dt * 4));
  lookTarget.lerp(new THREE.Vector3(0, 0, 0), 1 - Math.exp(-dt * 5));
  camera.lookAt(lookTarget);
  if (S.shake > 0) {
    camera.position.x += rand(-1, 1) * S.shake * 0.5;
    camera.position.y += rand(-1, 1) * S.shake * 0.5;
    S.shake = Math.max(0, S.shake - dt * 2.2);
  }
}

// ============================================================ loop utama
let last = performance.now();
let fpsAcc = 0, fpsN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  S.time += dt;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { setText('fps', `${Math.round(fpsN / fpsAcc)} FPS`); fpsAcc = 0; fpsN = 0; }

  const sedangMain = S.mode === 'play' && !hangarOpen;
  if (document.body.classList.contains('playing') !== sedangMain) document.body.classList.toggle('playing', sedangMain);
  if (sedangMain) {
    updatePlayer(dt);
    updateAlurLevel(dt);
    updateMusuh(dt);
    updatePeluru(dt);
    updatePickup(dt);
    updateUltimate(dt);
    if (S.comboT > 0) { S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; }
    if (P.dead) {
      P.deadT -= dt;
      if (P.deadT <= 0 && S.mode === 'play') gameOver();
    }
    updateHUD();
  }
  for (let i = effects.length - 1; i >= 0; i--) if (!effects[i].update(dt)) effects.splice(i, 1);
  particles.update(dt);
  pBullets.sync();
  eBullets.sync();
  updateLatar(dt);
  updateKamera(dt);
  renderer.render(scene, camera);
}

// ============================================================ mulai
window.addEventListener('resize', resize);
resize();
terapkanModeBrowser();
$('pilotName').value = localStorage.getItem('sv3d_pilot') || '';
segarkanToggle();
await muatProfil();
S.mode = 'menu';
tampilkanOverlay('ovMenu');
muatLeaderboard($('lbList'));
$('loading').classList.add('hidden');
requestAnimationFrame(frame);

// Untuk debugging/QA dari konsol browser
window.__sv3d = { S, P, enemies, get boss() { return boss; }, mulaiBoss, aktifkanUltimate, isiEnergi };
// Kait QA otomatis lewat event DOM (bisa dipicu dari skrip uji yang tidak berbagi `window`)
document.addEventListener('sv3d-qa', (ev) => {
  const a = ev.detail || '';
  if (a === 'boss') { S.toSpawn = 0; enemies.slice().forEach((e) => kenaiMusuh(e, 999)); S.phase = 'boss'; mulaiBoss(); }
  if (a === 'god') P.invul = 999;
  if (a === 'isi') P.energy = 100;
  if (a.startsWith('level:')) S.level = parseInt(a.slice(6), 10);
  if (a === 'ult') { P.energy = 100; aktifkanUltimate(); }
  if (a === 'bossLow' && boss) boss.hp = 1;
  if (a === 'bossHalf' && boss) boss.hp = boss.maxHp * 0.45;
  if (a === 'die') { P.invul = 0; P.dash = 0; P.shields = 0; P.hp = 1; lukaiPemain(); }
  document.body.dataset.qa = JSON.stringify({
    mode: S.mode, phase: S.phase, level: S.level, score: S.score, hp: P.hp, energy: P.energy,
    px: +P.x.toFixed(2), pz: +P.z.toFixed(2), dash: P.dash > 0 || P.dashCd > 0, ult: P.ult ? P.ult.type : null, kursorTersembunyi: document.body.classList.contains('playing'),
    layar: (() => { const v = new THREE.Vector3(P.x, 0, P.z).project(camera); return [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)]; })(),
    enemies: enemies.length, ebullets: eBullets.list.length, boss: boss ? { hp: boss.hp, max: boss.maxHp, tier: boss.tier, rage: boss.rage } : null,
    credits: profile && profile.credits, levelCredits: S.levelCredits,
  });
});
