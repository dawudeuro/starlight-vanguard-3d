// STARLIGHT VANGUARD 3D — pembangun mesh 3D prosedural (tanpa file model eksternal).
// Konvensi: bidang tempur = X-Z (y = 0). Pesawat pemain menghadap -Z, musuh menghadap +Z.

import * as THREE from 'three';

// ---------------------------------------------------------------- tekstur & bahan
let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.25)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  _glowTex.colorSpace = THREE.SRGBColorSpace;
  return _glowTex;
}

function nebulaTexture(warnaA, warnaB, seed) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  let s = seed;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 26; i++) {
    const x = 60 + rnd() * 136, y = 60 + rnd() * 136, r = 30 + rnd() * 80;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const w = i % 2 ? warnaA : warnaB;
    grad.addColorStop(0, w.replace('A', (0.10 + rnd() * 0.12).toFixed(2)));
    grad.addColorStop(1, w.replace('A', '0'));
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function glowSprite(warna, ukuran = 1, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color: warna, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  s.scale.set(ukuran, ukuran, 1);
  return s;
}

const std = (color, emissive = 0x000000, ei = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, metalness: 0.55, roughness: 0.35, ...extra });
const neon = (color, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, blending: THREE.AdditiveBlending, depthWrite: false });

// ---------------------------------------------------------------- skin
export const SKINS = {
  vanguard: { hull: 0xe8f1ff, dark: 0x2a3550, accent: 0x49e3ff, glow: 0x49e3ff, glass: 0x7ff3ff },
  crimson: { hull: 0xb3122e, dark: 0x3a0a14, accent: 0xffc857, glow: 0xff6a3a, glass: 0xffd27a },
  obsidian: { hull: 0x1d1a2b, dark: 0x0b0a12, accent: 0xb15cff, glow: 0xc77dff, glass: 0xd29bff },
  solaris: { hull: 0xf2c14e, dark: 0x3d3010, accent: 0x2ee59d, glow: 0x52ffb8, glass: 0x9dffd8 },
};

function sayap(sisi, panjang, warna) {
  // Bentuk sayap di bidang XY lalu dibaringkan ke bidang XZ.
  const s = new THREE.Shape();
  s.moveTo(0.25 * sisi, -0.45);
  s.lineTo(panjang * sisi, 0.35);
  s.lineTo(panjang * sisi, 0.7);
  s.lineTo(0.25 * sisi, 0.62);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.03, 0);
  return new THREE.Mesh(geo, warna);
}

// ---------------------------------------------------------------- pesawat pemain
export function buildPlayerShip(upgrades = {}, skinId = 'vanguard') {
  const sk = SKINS[skinId] || SKINS.vanguard;
  const up = { cannon: 1, hull: 1, engine: 1, shield_cap: 0, magnet: 1, wingman: 0, ...upgrades };
  const g = new THREE.Group();
  const body = new THREE.Group(); // bagian yang ikut barrel roll
  g.add(body);

  const mHull = std(sk.hull, sk.hull, 0.05);
  const mDark = std(sk.dark, 0x000000, 0, { metalness: 0.8, roughness: 0.4 });
  const mAccent = std(sk.accent, sk.accent, 0.9);
  const mGlass = std(sk.glass, sk.glass, 0.6, { metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.85 });

  // Badan utama + hidung
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 1.5, 10), mHull);
  fus.rotation.x = Math.PI / 2;
  fus.position.z = 0.15;
  body.add(fus);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.15, 10), mHull);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -1.15;
  body.add(nose);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 1.6), mAccent);
  stripe.position.set(0, 0.33, -0.2);
  body.add(stripe);

  // Kokpit kaca
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), mGlass);
  cockpit.scale.set(1, 0.75, 2.0);
  cockpit.position.set(0, 0.22, -0.35);
  body.add(cockpit);

  // Sayap & ujung sayap menyala
  const panjangSayap = 1.55 + 0.08 * up.hull;
  for (const sisi of [-1, 1]) {
    body.add(sayap(sisi, panjangSayap, mHull));
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.5), mAccent);
    tip.position.set(panjangSayap * sisi, 0.05, 0.52);
    body.add(tip);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.5), mDark);
    fin.position.set(0.32 * sisi, 0.32, 0.75);
    fin.rotation.z = -0.35 * sisi;
    body.add(fin);
  }

  // Meriam: jumlah laras mengikuti level Plasma Cannon
  const lars = {
    1: [[0, -1.6]],
    2: [[-0.75, -0.55], [0.75, -0.55]],
    3: [[0, -1.6], [-0.75, -0.55], [0.75, -0.55]],
    4: [[-0.75, -0.55], [0.75, -0.55], [-1.15, -0.25], [1.15, -0.25]],
    5: [[0, -1.7], [-0.75, -0.55], [0.75, -0.55], [-1.15, -0.25], [1.15, -0.25]],
  }[Math.max(1, Math.min(5, up.cannon))];
  const muzzles = [];
  for (const [x, z] of lars) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.9, 8), mDark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(x, 0.02, z + 0.2);
    body.add(barrel);
    const ujung = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 8), mAccent);
    ujung.rotation.x = Math.PI / 2;
    ujung.position.set(x, 0.02, z - 0.25);
    body.add(ujung);
    muzzles.push(new THREE.Vector3(x, 0, z - 0.3));
  }

  // Pelat armor samping: bertambah sesuai level Titanium Hull
  for (let i = 0; i < up.hull - 1; i++) {
    const sisi = i % 2 === 0 ? 1 : -1;
    const baris = Math.floor(i / 2);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.55), mDark);
    plate.position.set(0.4 * sisi, 0.02, -0.05 + baris * 0.6);
    plate.rotation.y = 0.08 * sisi;
    body.add(plate);
    const rivet = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.04, 0.4), mAccent);
    rivet.position.set(0.41 * sisi, 0.16, -0.05 + baris * 0.6);
    body.add(rivet);
  }

  // Mesin & api thruster: makin besar & terang sesuai level Ion Thruster
  const flames = [];
  const skalaApi = 0.7 + 0.22 * up.engine;
  for (const sisi of [-1, 1]) {
    const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.7, 10), mDark);
    nac.rotation.x = Math.PI / 2;
    nac.position.set(0.34 * sisi, 0, 0.85);
    body.add(nac);
    const api = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1, 10), neon(sk.glow, 0.85));
    api.rotation.x = Math.PI / 2; // ujung kerucut ke +Z (ke belakang)
    api.position.set(0.34 * sisi, 0, 1.2 + 0.5 * skalaApi);
    api.scale.set(1, skalaApi, 1);
    body.add(api);
    const inti = glowSprite(sk.glow, 0.9 + 0.25 * up.engine, 0.9);
    inti.position.set(0.34 * sisi, 0, 1.22);
    body.add(inti);
    flames.push({ api, inti, dasarZ: 1.2 + 0.5 * skalaApi, skala: skalaApi });
  }

  // Gelembung Energy Shield
  const shield = new THREE.Group();
  shield.add(new THREE.Mesh(new THREE.SphereGeometry(1.75, 24, 16), neon(0x49e3ff, 0.12)));
  const kisi = new THREE.Mesh(new THREE.IcosahedronGeometry(1.8, 1), new THREE.MeshBasicMaterial({
    color: 0x9ff6ff, wireframe: true, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  shield.add(kisi);
  shield.visible = false;
  g.add(shield);

  // Indikator Ultimate siap
  const ultGlow = glowSprite(sk.accent, 3.2, 0.0);
  ultGlow.position.y = 0.1;
  g.add(ultGlow);

  g.userData = { body, flames, shield, ultGlow, muzzles, skin: sk };
  return g;
}

export function buildDrone(skinId = 'vanguard') {
  const sk = SKINS[skinId] || SKINS.vanguard;
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), std(sk.hull, sk.accent, 0.3));
  core.scale.set(1, 0.6, 1.4);
  g.add(core);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.04, 6, 20), neon(sk.accent, 0.9));
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const glow = glowSprite(sk.glow, 1.1, 0.7);
  glow.position.z = 0.35;
  g.add(glow);
  g.userData = { ring };
  return g;
}

// ---------------------------------------------------------------- musuh
const _mEnemy = {};
function mEnemy(kunci, buat) { return _mEnemy[kunci] || (_mEnemy[kunci] = buat()); }

export function buildEnemy(tipe) {
  const g = new THREE.Group();
  if (tipe === 'scout') {
    const m = mEnemy('scout', () => std(0xff4d6d, 0xff1f4b, 0.35));
    const dart = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.4, 4), m);
    dart.rotation.x = Math.PI / 2; // ujung ke +Z (menukik ke pemain)
    dart.rotation.y = Math.PI / 4;
    g.add(dart);
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.35), mEnemy('scoutDark', () => std(0x3b0d1a)));
      w.position.set(0.45 * s, 0, -0.3);
      w.rotation.y = 0.5 * s;
      g.add(w);
    }
    const eye = glowSprite(0xff3366, 1.2, 0.9);
    eye.position.z = -0.6;
    g.add(eye);
    g.userData.radius = 0.75;
  } else if (tipe === 'striker') {
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), mEnemy('striker', () => std(0xff9a3c, 0xff6a00, 0.3)));
    body.scale.set(0.9, 0.55, 1.4);
    g.add(body);
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.45), mEnemy('strikerDark', () => std(0x3a1c06)));
      w.position.set(0.8 * s, 0, -0.15);
      w.rotation.y = -0.45 * s;
      g.add(w);
      const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.6), mEnemy('strikerGun', () => std(0xffd166, 0xffb000, 0.8)));
      gun.position.set(1.3 * s, 0, 0.1);
      g.add(gun);
    }
    const eye = glowSprite(0xffa040, 1.3, 0.9);
    eye.position.z = 0.5;
    g.add(eye);
    g.userData.radius = 0.95;
  } else {
    const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 0), mEnemy('heavy', () => std(0x7b4dff, 0x4a1fd1, 0.25, { flatShading: true })));
    body.scale.set(1.25, 0.7, 1.1);
    g.add(body);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.12, 6, 18), mEnemy('heavyRing', () => std(0x2b1f4d, 0x000000, 0, { metalness: 0.9 })));
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    for (const s of [-1, 1]) {
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.9, 8), mEnemy('heavyGun', () => std(0xc9b6ff, 0x9a7bff, 0.7)));
      gun.rotation.x = Math.PI / 2;
      gun.position.set(0.75 * s, 0, 0.8);
      g.add(gun);
    }
    const eye = glowSprite(0xb18cff, 2.0, 0.85);
    eye.position.y = 0.4;
    g.add(eye);
    g.userData.ring = ring;
    g.userData.radius = 1.35;
  }
  return g;
}

// ---------------------------------------------------------------- boss bertingkat
export const BOSS_INFO = [
  null,
  { nama: 'Vanguard Corvette', warna: 0xff5c5c },
  { nama: 'Twin-Blade Interceptor', warna: 0xff9a3c },
  { nama: 'Star Dreadnought', warna: 0xb15cff },
  { nama: 'Void Leviathan', warna: 0x3cf0c8 },
  { nama: 'Apex Titan / Overlord', warna: 0xffd166 },
];

export function buildBoss(tier) {
  const t = Math.max(1, Math.min(5, tier));
  const info = BOSS_INFO[t];
  const g = new THREE.Group();
  const mArmor = std(0x6c7596, 0x1a1f33, 0.4, { metalness: 0.7, roughness: 0.4, flatShading: true });
  const mTrim = std(info.warna, info.warna, 0.6);
  const mCore = std(0xffffff, info.warna, 2.2);
  const rings = [];
  const turrets = [];
  let radius = 2.6;

  const tambah = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.scale.set(sx, sy, sz);
    g.add(m);
    return m;
  };

  let core;
  if (t === 1) {
    // Korvet memanjang dengan meriam haluan
    tambah(new THREE.CylinderGeometry(0.9, 1.4, 4.8, 8), mArmor, 0, 0, 0, Math.PI / 2);
    tambah(new THREE.ConeGeometry(0.9, 1.6, 8), mArmor, 0, 0, 3.2, Math.PI / 2);
    for (const s of [-1, 1]) {
      tambah(new THREE.BoxGeometry(2.4, 0.18, 1.6), mArmor, 1.6 * s, 0, -0.6, 0, 0.25 * s);
      tambah(new THREE.BoxGeometry(0.2, 0.25, 1.4), mTrim, 2.7 * s, 0, -0.5);
      turrets.push(new THREE.Vector3(2.4 * s, 0, 0.6));
    }
    core = tambah(new THREE.SphereGeometry(0.6, 16, 12), mCore, 0, 0.8, 0.4);
    turrets.push(new THREE.Vector3(0, 0, 3.6));
    radius = 2.6;
  } else if (t === 2) {
    // Interceptor dengan dua bilah sayap besar + turret di ujung
    tambah(new THREE.OctahedronGeometry(1.6, 0), mArmor, 0, 0, 0, 0, 0, 0, 1, 0.55, 1.8);
    for (const s of [-1, 1]) {
      const blade = new THREE.Shape();
      blade.moveTo(0, -0.6); blade.lineTo(4.4 * s, 1.4); blade.lineTo(4.6 * s, 2.4); blade.lineTo(0.4 * s, 1.0);
      const geo = new THREE.ExtrudeGeometry(blade, { depth: 0.18, bevelEnabled: false });
      geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(geo, mArmor);
      g.add(m);
      tambah(new THREE.BoxGeometry(0.25, 0.22, 1.6), mTrim, 2.3 * s, 0.12, 0.6, 0, -0.45 * s);
      tambah(new THREE.CylinderGeometry(0.45, 0.5, 0.6, 10), mTrim, 4.4 * s, 0.25, 1.9);
      tambah(new THREE.CylinderGeometry(0.12, 0.12, 1.2, 8), mArmor, 4.4 * s, 0.25, 2.5, Math.PI / 2);
      turrets.push(new THREE.Vector3(4.4 * s, 0, 3.0));
    }
    core = tambah(new THREE.SphereGeometry(0.7, 16, 12), mCore, 0, 0.7, 0.3);
    turrets.push(new THREE.Vector3(0, 0, 2.6));
    radius = 3.0;
  } else if (t === 3) {
    // Kapal induk piringan dengan cincin energi berputar
    tambah(new THREE.CylinderGeometry(3.2, 3.6, 0.9, 24), mArmor);
    tambah(new THREE.CylinderGeometry(1.8, 2.6, 1.3, 16), mArmor, 0, 0.6, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      tambah(new THREE.BoxGeometry(0.4, 0.4, 1.0), mTrim, Math.sin(a) * 3.3, 0.2, Math.cos(a) * 3.3, 0, a);
    }
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(4.3 + i * 0.9, 0.09, 6, 48), neon(info.warna, 0.85));
      r.rotation.x = Math.PI / 2 + (i ? 0.35 : -0.35);
      g.add(r);
      rings.push(r);
    }
    core = tambah(new THREE.SphereGeometry(1.0, 20, 14), mCore, 0, 1.3, 0);
    turrets.push(new THREE.Vector3(0, 0, 2.5));
    radius = 3.6;
  } else if (t === 4) {
    // Leviathan: badan ruas-ruas seperti ular dengan rahang & duri
    for (let i = 0; i < 6; i++) {
      const s = 1.6 - i * 0.18;
      const seg = tambah(new THREE.IcosahedronGeometry(s, 0), mArmor, 0, 0, -i * 1.6, 0, 0, 0, 1.2, 0.6, 1);
      seg.userData.segmen = i;
      rings.push(seg);
      for (const sisi of [-1, 1]) tambah(new THREE.ConeGeometry(0.25, 1.4, 5), mTrim, sisi * (s + 0.4), 0, -i * 1.6, 0, 0, -sisi * Math.PI / 2);
    }
    for (const s of [-1, 1]) {
      tambah(new THREE.BoxGeometry(0.9, 0.35, 2.6), mArmor, 1.3 * s, 0, 2.0, 0, -0.35 * s);
      turrets.push(new THREE.Vector3(1.8 * s, 0, 3.1));
    }
    core = tambah(new THREE.SphereGeometry(0.9, 20, 14), mCore, 0, 0.6, 1.0);
    turrets.push(new THREE.Vector3(0, 0, 2.8));
    radius = 3.4;
  } else {
    // Apex Titan: benteng raksasa berlapis cincin, duri, dan inti besar
    tambah(new THREE.DodecahedronGeometry(3.0, 0), mArmor, 0, 0, 0, 0, 0, 0, 1.3, 0.55, 1.0);
    const geoDuri = new THREE.ConeGeometry(0.4, 2.2, 5);
    geoDuri.rotateX(Math.PI / 2); // ujung duri ke +Z lokal, lalu diputar mengelilingi badan
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      tambah(geoDuri, mTrim, Math.sin(a) * 3.9, 0, Math.cos(a) * 3.3, 0, a);
    }
    for (const s of [-1, 1]) {
      tambah(new THREE.BoxGeometry(3.2, 0.6, 2.4), mArmor, 4.2 * s, 0, 0.4);
      tambah(new THREE.CylinderGeometry(0.55, 0.65, 0.7, 10), mTrim, 5.3 * s, 0.4, 1.4);
      turrets.push(new THREE.Vector3(5.3 * s, 0, 2.2));
    }
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(2.0 + i * 0.7, 0.1, 6, 40), neon(info.warna, 0.9));
      r.rotation.set(Math.PI / 2 + i * 0.5, i * 0.7, 0);
      r.position.y = 1.2;
      g.add(r);
      rings.push(r);
    }
    core = tambah(new THREE.SphereGeometry(1.3, 24, 16), mCore, 0, 1.2, 0.6);
    turrets.push(new THREE.Vector3(0, 0, 3.2));
    radius = 4.4;
  }
  const halo = glowSprite(info.warna, 5 + t, 0.6);
  halo.position.copy(core.position);
  g.add(halo);

  g.userData = { core, mCore, mTrim, halo, rings, turrets, radius, tier: t, info };
  return g;
}

// ---------------------------------------------------------------- pickup
const _geoKoin = new THREE.CylinderGeometry(0.34, 0.34, 0.09, 20);
const _mKoin = std(0xffc857, 0xffa000, 0.8, { metalness: 0.9, roughness: 0.2 });
export function buildCoin() {
  const g = new THREE.Group();
  const c = new THREE.Mesh(_geoKoin, _mKoin);
  c.rotation.x = Math.PI / 2;
  g.add(c);
  g.add(glowSprite(0xffc857, 1.3, 0.7));
  g.userData.spin = c;
  return g;
}

export function buildEnergyCell() {
  const g = new THREE.Group();
  const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 10), std(0x49e3ff, 0x49e3ff, 1.4));
  c.rotation.z = Math.PI / 4;
  g.add(c);
  g.add(glowSprite(0x49e3ff, 1.8, 0.8));
  g.userData.spin = c;
  return g;
}

export function buildRepair() {
  const g = new THREE.Group();
  const m = std(0x52e5a8, 0x2ccf8a, 1.2);
  const a = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.22), m);
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.7), m);
  const inner = new THREE.Group();
  inner.add(a, b);
  g.add(inner);
  g.add(glowSprite(0x52e5a8, 1.6, 0.7));
  g.userData.spin = inner;
  return g;
}

// ---------------------------------------------------------------- latar
export function buildAsteroid(ukuran = 1) {
  const geo = new THREE.IcosahedronGeometry(ukuran, 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(0.78 + Math.random() * 0.4);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, std(0x55505e, 0x000000, 0, { metalness: 0.1, roughness: 0.95, flatShading: true }));
}

export function buildStarfield(jumlah = 1600) {
  const pos = new Float32Array(jumlah * 3);
  const col = new Float32Array(jumlah * 3);
  const palet = [new THREE.Color(0xffffff), new THREE.Color(0x9fd8ff), new THREE.Color(0xffd6f0), new THREE.Color(0xfff1b8)];
  for (let i = 0; i < jumlah; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 200;
    pos[i * 3 + 1] = -8 - Math.random() * 60;
    pos[i * 3 + 2] = -170 + Math.random() * 220;
    const c = palet[(Math.random() * palet.length) | 0];
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.55, map: glowTexture(), vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  });
  return new THREE.Points(geo, mat);
}

export function buildNebula() {
  const g = new THREE.Group();
  const warna = [
    ['rgba(120,60,255,A)', 'rgba(255,80,160,A)'],
    ['rgba(40,140,255,A)', 'rgba(90,40,200,A)'],
    ['rgba(255,90,140,A)', 'rgba(60,200,255,A)'],
  ];
  for (let i = 0; i < 6; i++) {
    const [a, b] = warna[i % 3];
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(130, 130),
      new THREE.MeshBasicMaterial({ map: nebulaTexture(a, b, 17 + i * 31), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = i;
    m.position.set((i % 2 ? 1 : -1) * (30 + i * 8), -75 - i * 3, -60 - i * 45);
    g.add(m);
  }
  return g;
}

// ---------------------------------------------------------------- efek ultimate & boss
export function buildBeam(warna) {
  const g = new THREE.Group();
  const luar = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 1, 20, 1, true), neon(warna, 0.45));
  const inti = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1, 14, 1, true), neon(0xffffff, 0.95));
  for (const m of [luar, inti]) {
    m.geometry.translate(0, 0.5, 0);
    m.rotation.x = -Math.PI / 2; // memanjang ke -Z
    g.add(m);
  }
  const pangkal = glowSprite(warna, 5, 1);
  g.add(pangkal);
  g.userData = { luar, inti, pangkal };
  return g;
}

export function buildShockRing(warna) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64), new THREE.MeshBasicMaterial({
    color: warna, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function buildMissile(warna) {
  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.6, 6), std(0xeeeeee, warna, 0.6));
  b.rotation.x = -Math.PI / 2;
  g.add(b);
  const ekor = glowSprite(warna, 1.1, 1);
  ekor.position.z = 0.35;
  g.add(ekor);
  return g;
}

export function buildSweepLaser() {
  // Panjang 1 satuan di sumbu +Z lokal; diskalakan & diputar oleh game.
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, 0.5);
  const warn = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff2244, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const beam = new THREE.Mesh(geo.clone(), new THREE.MeshBasicMaterial({ color: 0xff5577, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const inti = new THREE.Mesh(geo.clone(), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  g.add(warn, beam, inti);
  g.userData = { warn, beam, inti };
  return g;
}
