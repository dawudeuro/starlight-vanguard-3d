// Uji mode browser (static/js/apilokal.js) dengan skenario yang sama seperti test_runner.py.
// Jalankan: node test_apilokal.mjs   (dipanggil otomatis oleh test_runner.py bila Node tersedia)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const toko = new Map();
globalThis.localStorage = {
  getItem: (k) => (toko.has(k) ? toko.get(k) : null),
  setItem: (k, v) => toko.set(k, String(v)),
  removeItem: (k) => toko.delete(k),
};
globalThis.location = { href: 'https://contoh.github.io/starlight-vanguard-3d/', hostname: 'contoh.github.io' };
globalThis.fetch = async (url) => ({ json: async () => JSON.parse(readFileSync(fileURLToPath(url), 'utf-8')) });

const { apiLokal } = await import('./static/js/apilokal.js');
const kirim = (path, body) => apiLokal(path, body);

// Leaderboard: urutan, sanitasi, validasi, Top 10
assert.deepEqual((await kirim('/api/leaderboard')).leaderboard, []);
await kirim('/api/leaderboard', { nama: 'Nova Star', skor: 3200, wave: 4, combo_maks: 5 });
await kirim('/api/leaderboard', { nama: 'Dawud <script>', skor: 5800, wave: 6, combo_maks: 5 });
let lb = (await kirim('/api/leaderboard')).leaderboard;
assert.equal(lb[0].nama, 'Dawud script');
assert.equal((await kirim('/api/leaderboard', { nama: 'X', skor: -50, wave: 1, combo_maks: 1 })).ok, false);
for (let i = 0; i < 12; i++) await kirim('/api/leaderboard', { nama: `Pilot ${i}`, skor: 100 * (i + 1), wave: 1, combo_maks: 1 });
lb = (await kirim('/api/leaderboard')).leaderboard;
assert.equal(lb.length, 10);
assert.equal(lb[0].skor, 5800);

// Profil & reward
let r = await kirim('/api/profile?nama=Dawud');
assert.equal(r.profile.credits, 0);
assert.deepEqual(r.profile.upgrades, { cannon: 1, hull: 1, engine: 1, shield_cap: 0, magnet: 1, wingman: 0 });
let p = (await kirim('/api/profile/reward', { nama: 'Dawud', credits: 900, score: 12000, level: 3 })).profile;
p = (await kirim('/api/profile/reward', { nama: 'dawud', credits: 100, score: 500, level: 1 })).profile;
assert.equal(p.credits, 1000);
assert.equal(p.high_score, 12000);
assert.equal(p.highest_level, 3);
assert.equal((await kirim('/api/profile/reward', { nama: 'Dawud', credits: -5 })).ok, false);
assert.equal((await kirim('/api/profile/reward', { nama: 'Dawud', credits: 'abc' })).ok, false);
assert.equal((await kirim('/api/profile/reward', { nama: 'Dawud', credits: 1e9 })).ok, false);
assert.equal(JSON.parse(localStorage.getItem('sv3d_profiles')).dawud.credits, 1000);

// Shop: kredit kurang, beli, duplikat, batas level, equip
await kirim('/api/profile/reward', { nama: 'Vega', credits: 2900, score: 0, level: 1 });
assert.equal((await kirim('/api/shop/buy', { nama: 'Vega', kind: 'ultimate', item: 'orbital' })).status, 402);
r = await kirim('/api/shop/buy', { nama: 'Vega', kind: 'upgrade', item: 'cannon' });
assert.equal(r.spent, 300);
r = await kirim('/api/shop/buy', { nama: 'Vega', kind: 'skin', item: 'crimson' });
assert.equal(r.profile.credits, 1800);
assert.equal((await kirim('/api/shop/buy', { nama: 'Vega', kind: 'skin', item: 'crimson' })).status, 409);
assert.equal((await kirim('/api/shop/buy', { nama: 'Vega', kind: 'upgrade', item: 'warp' })).status, 400);
await kirim('/api/profile/reward', { nama: 'Vega', credits: 20000, score: 0, level: 1 });
for (let i = 0; i < 3; i++) assert.equal((await kirim('/api/shop/buy', { nama: 'Vega', kind: 'upgrade', item: 'cannon' })).ok, true);
assert.equal((await kirim('/api/shop/buy', { nama: 'Vega', kind: 'upgrade', item: 'cannon' })).status, 409);
r = await kirim('/api/shop/buy', { nama: 'Vega', kind: 'ultimate', item: 'supernova' });
assert.equal(r.profile.equipped_ultimate, 'supernova');
assert.equal((await kirim('/api/shop/equip', { nama: 'Vega', kind: 'ultimate', item: 'orbital' })).status, 403);
assert.equal((await kirim('/api/shop/equip', { nama: 'Vega', kind: 'skin', item: 'vanguard' })).profile.skin, 'vanguard');

console.log('  [PASS] Mode browser (localStorage) setara dengan API Flask');
