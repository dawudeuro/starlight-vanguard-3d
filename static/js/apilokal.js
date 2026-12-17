// STARLIGHT VANGUARD 3D — "server" versi browser untuk hosting statis (GitHub Pages, Vercel static).
// Meniru aturan app.py (harga, batas level, validasi, Top 10), tetapi menyimpan
// profil & papan skor di localStorage pengunjung. Katalog dibaca dari static/katalog.json
// yang juga dipakai server Flask, jadi harga tidak pernah berbeda.

const KUNCI_PROFIL = 'sv3d_profiles';
const KUNCI_SKOR = 'sv3d_leaderboard';
let katalog = null;

async function muatKatalog() {
  if (!katalog) {
    const url = new URL('../katalog.json', import.meta.url);
    katalog = await (await fetch(url)).json();
  }
  return katalog;
}

const baca = (k, bawaan) => {
  try {
    const v = JSON.parse(localStorage.getItem(k));
    return v && typeof v === typeof bawaan && Array.isArray(v) === Array.isArray(bawaan) ? v : bawaan;
  } catch (e) { return bawaan; }
};
const tulis = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export function bersihkanNama(raw) {
  return String(raw ?? 'Pilot').trim().replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 18).trim() || 'Pilot';
}

function profilBaru(nama) {
  const up = {};
  for (const [k, v] of Object.entries(katalog.upgrades)) up[k] = v.min;
  return {
    nama, credits: 0, high_score: 0, highest_level: 1, upgrades: up,
    unlocked_skins: ['vanguard'], skin: 'vanguard', unlocked_ultimates: ['hyperion'], equipped_ultimate: 'hyperion',
  };
}

function rapikan(p, nama) {
  const dasar = profilBaru(nama);
  for (const [k, v] of Object.entries(dasar)) if (!(k in p)) p[k] = structuredClone(v);
  for (const [k, info] of Object.entries(katalog.upgrades)) {
    const lv = parseInt(p.upgrades[k], 10);
    p.upgrades[k] = Math.max(info.min, Math.min(info.maks, Number.isFinite(lv) ? lv : info.min));
  }
  p.unlocked_skins = p.unlocked_skins.filter((s) => s in katalog.skins);
  if (!p.unlocked_skins.length) p.unlocked_skins = ['vanguard'];
  p.unlocked_ultimates = p.unlocked_ultimates.filter((u) => u in katalog.ultimates);
  if (!p.unlocked_ultimates.length) p.unlocked_ultimates = ['hyperion'];
  if (!p.unlocked_skins.includes(p.skin)) p.skin = 'vanguard';
  if (!p.unlocked_ultimates.includes(p.equipped_ultimate)) p.equipped_ultimate = 'hyperion';
  return p;
}

function ambilProfil(semua, nama) {
  const k = nama.toLowerCase();
  if (!semua[k] || typeof semua[k] !== 'object') semua[k] = profilBaru(nama);
  return rapikan(semua[k], semua[k].nama || nama);
}

const gagal = (error, status = 400) => ({ ok: false, error, status });
const bulat = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  return Number.isInteger(n) ? n : null;
};

function waktuSekarang() {
  const d = new Date();
  const dua = (n) => String(n).padStart(2, '0');
  return `${dua(d.getDate())}/${dua(d.getMonth() + 1)} ${dua(d.getHours())}:${dua(d.getMinutes())}`;
}

export async function apiLokal(path, body) {
  await muatKatalog();
  const url = new URL(path, location.href);
  const rute = url.pathname.replace(/^.*\/api\//, '/api/');
  const data = body || {};

  if (rute === '/api/leaderboard') {
    if (!body) return { ok: true, leaderboard: baca(KUNCI_SKOR, []) };
    const skor = bulat(data.skor ?? 0), wave = bulat(data.wave ?? 1), combo = bulat(data.combo_maks ?? 1);
    if (skor === null || wave === null || combo === null) return gagal('Data skor tidak valid.');
    if (skor < 0 || wave < 1 || combo < 1) return gagal('Nilai skor, wave, atau combo tidak valid.');
    const daftar = baca(KUNCI_SKOR, []);
    daftar.push({ nama: bersihkanNama(data.nama), skor, wave, combo_maks: combo, waktu: waktuSekarang() });
    daftar.sort((a, b) => b.skor - a.skor || b.wave - a.wave || a.waktu.localeCompare(b.waktu));
    const hasil = daftar.slice(0, 10);
    tulis(KUNCI_SKOR, hasil);
    return { ok: true, leaderboard: hasil };
  }

  const semua = baca(KUNCI_PROFIL, {});
  const simpan = () => tulis(KUNCI_PROFIL, semua);

  if (rute === '/api/profile') {
    const p = ambilProfil(semua, bersihkanNama(url.searchParams.get('nama')));
    simpan();
    return { ok: true, profile: p, catalog: { upgrades: katalog.upgrades, skins: katalog.skins, ultimates: katalog.ultimates } };
  }

  const nama = bersihkanNama(data.nama);

  if (rute === '/api/profile/reward') {
    const kredit = bulat(data.credits ?? 0), skor = bulat(data.score ?? 0), level = bulat(data.level ?? 1);
    if (kredit === null || skor === null || level === null) return gagal('Data reward tidak valid.');
    if (kredit < 0 || skor < 0 || level < 1) return gagal('Kredit, skor, atau level tidak boleh negatif.');
    if (kredit > katalog.batas_reward_per_kirim) return gagal(`Kredit per kiriman maksimal ${katalog.batas_reward_per_kirim}.`);
    const p = ambilProfil(semua, nama);
    p.credits += kredit;
    p.high_score = Math.max(p.high_score, skor);
    p.highest_level = Math.max(p.highest_level, level);
    simpan();
    return { ok: true, profile: p, added: kredit };
  }

  const jenis = String(data.kind ?? ''), item = String(data.item ?? '');

  if (rute === '/api/shop/buy') {
    const p = ambilProfil(semua, nama);
    let harga, info;
    if (jenis === 'upgrade') {
      info = katalog.upgrades[item];
      if (!info) return gagal('Upgrade tidak dikenal.');
      const lv = p.upgrades[item];
      if (lv >= info.maks) return gagal(`${info.nama} sudah level maksimal.`, 409);
      harga = info.biaya[lv - info.min];
    } else if (jenis === 'skin' || jenis === 'ultimate') {
      const kat = jenis === 'skin' ? katalog.skins : katalog.ultimates;
      const milik = jenis === 'skin' ? p.unlocked_skins : p.unlocked_ultimates;
      info = kat[item];
      if (!info) return gagal(`${jenis === 'skin' ? 'Skin' : 'Ultimate'} tidak dikenal.`);
      if (milik.includes(item)) return gagal(`${jenis === 'skin' ? 'Skin' : 'Ultimate'} ini sudah dimiliki.`, 409);
      harga = info.harga;
    } else {
      return gagal('Jenis barang harus upgrade, skin, atau ultimate.');
    }
    if (p.credits < harga) return gagal(`Kredit kurang: butuh ${harga}, punya ${p.credits}.`, 402);
    p.credits -= harga;
    if (jenis === 'upgrade') p.upgrades[item] += 1;
    else if (jenis === 'skin') { p.unlocked_skins.push(item); p.skin = item; }
    else { p.unlocked_ultimates.push(item); p.equipped_ultimate = item; }
    simpan();
    return { ok: true, profile: p, spent: harga };
  }

  if (rute === '/api/shop/equip') {
    const p = ambilProfil(semua, nama);
    if (jenis === 'skin') {
      if (!p.unlocked_skins.includes(item)) return gagal('Skin belum dibuka.', 403);
      p.skin = item;
    } else if (jenis === 'ultimate') {
      if (!p.unlocked_ultimates.includes(item)) return gagal('Ultimate belum dibuka.', 403);
      p.equipped_ultimate = item;
    } else {
      return gagal('Yang bisa dipakai hanya skin atau ultimate.');
    }
    simpan();
    return { ok: true, profile: p };
  }

  return gagal('Rute tidak dikenal.', 404);
}
