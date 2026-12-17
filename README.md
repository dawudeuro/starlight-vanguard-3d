# Starlight Vanguard 3D

Arcade space shooter 3D yang berjalan langsung di browser. Kumpulkan Star Credits, modifikasi pesawat di Hangar Shop, lalu kalahkan boss yang makin kuat di setiap level.

**▶ Main sekarang:** https://dawudeuro.github.io/starlight-vanguard-3d/

Dirancang oleh Dawud Euro (konsep, arahan visual, kontrol, dan pengujian main) dan dibangun bersama AI coding assistant, Desember 2026.

## Fitur
- **Arena 3D, hitbox datar.** Model, kamera, ledakan, dan latar nebula semuanya 3D, tetapi pertempuran dikunci di satu bidang supaya jarak peluru selalu mudah dibaca.
- **Kursor = pesawat.** Pesawat selalu tepat di posisi kursor dan bisa bergerak sampai tepi jendela.
- **5 boss bertingkat**: Vanguard Corvette, Twin-Blade Interceptor, Star Dreadnought (bullet-hell spiral), Void Leviathan (laser sweep + minion), dan Apex Titan (3 fase serangan + Rage Mode di bawah 50% HP).
- **Hangar Shop**: 6 upgrade permanen yang mengubah bentuk pesawat (meriam, armor, mesin, perisai, magnet koin, drone wingman), 4 skin, dan 3 Ultimate (Hyperion Beam, Supernova Pulse, Orbital Swarm).
- **Energi & Ultimate** yang terisi dari tembakan yang kena, lebih cepat saat combo tinggi.
- **Semua suara disintesis kode** lewat Web Audio API, termasuk BGM synthwave. Tidak ada file audio.
- **Model 3D prosedural.** Tidak ada file model; semua mesh dibangun dari kode Three.js.

## Kontrol
| Aksi | Mouse / trackpad | Keyboard |
|---|---|---|
| Gerak | gerakkan kursor | `WASD` / panah |
| Tembak | otomatis (Auto: ON) · tahan klik kiri saat OFF | |
| Dash (kebal sesaat) | klik kanan · ketuk trackpad 2× | `Shift` / `E` |
| Ultimate (energi 100%) | tombol ULT | `Spasi` / `Q` / `F` |
| Jeda | | `Esc` / `P` |

Layar sentuh juga didukung: geser jari untuk bergerak, lalu pakai tombol DASH dan ULT.

## Dua cara menjalankan
**1. Statis (seperti versi online).** Cukup buka `index.html` lewat web server apa pun. Profil, kredit, dan papan skor disimpan di `localStorage` browser pemain.

```bash
python -m http.server 8000   # buka http://127.0.0.1:8000
```

**2. Dengan server Flask.** Profil & papan skor disimpan di `data/*.json`, dan versi 2D klasik tersedia di `/klasik`.

```bash
pip install -r requirements.txt
python app.py                # buka alamat yang muncul (mulai port 5005)
```

Kedua mode memakai katalog harga yang sama (`static/katalog.json`). Game otomatis memakai server bila tersedia, dan pindah ke mode browser bila tidak.

## Pengujian
```bash
python test_runner.py
```
Menguji API Flask (leaderboard, profil, reward, beli & pasang item, validasi error), memastikan halaman siap dihosting statis, lalu menjalankan skenario yang sama terhadap mode browser (`test_apilokal.mjs`, butuh Node.js).

## Struktur
```
index.html              halaman game (dipakai GitHub Pages)
static/js/game.js       game loop 60 FPS, kontrol, gelombang musuh, AI boss, Ultimate
static/js/models3d.js   mesh 3D prosedural
static/js/audio.js      efek suara & BGM Web Audio
static/js/apilokal.js   penyimpanan mode browser (localStorage)
static/katalog.json     harga & data Hangar Shop
app.py                  server Flask + API
templates/              halaman untuk Flask (3D & 2D klasik)
```

## Teknologi
Three.js r170 (CDN jsDelivr) · JavaScript ES Modules · Web Audio API · Python Flask
