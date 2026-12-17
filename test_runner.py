"""Uji Otomatis Projek 11 — STARLIGHT VANGUARD 3D (Flask + Leaderboard + Profil + Hangar Shop).

Jalankan:
    python test_runner.py
"""

from __future__ import annotations

import json
from pathlib import Path
import sys
import tempfile

ROOT_DIR = Path(__file__).resolve().parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app import buat_app, cari_port_kosong


def test_halaman_dan_leaderboard():
    assert 5005 <= cari_port_kosong(5005) <= 5030
    with tempfile.TemporaryDirectory() as tmp:
        app = buat_app(Path(tmp))
        c = app.test_client()

        # Halaman game utama
        res_home = c.get("/")
        assert res_home.status_code == 200 and b"STARLIGHT VANGUARD" in res_home.data

        # Leaderboard awalnya kosong
        assert c.get("/api/leaderboard").get_json()["leaderboard"] == []

        # Tambah beberapa skor & cek urutan tertinggi + sanitasi nama
        c.post("/api/leaderboard", json={"nama": "Nova Star", "skor": 3200, "wave": 4, "combo_maks": 5})
        c.post("/api/leaderboard", json={"nama": "Dawud <script>", "skor": 5800, "wave": 6, "combo_maks": 5})
        c.post("/api/leaderboard", json={"nama": "Liz", "skor": 1900, "wave": 2, "combo_maks": 3})

        lb = c.get("/api/leaderboard").get_json()["leaderboard"]
        assert len(lb) == 3
        assert lb[0]["nama"] == "Dawud script" and lb[0]["skor"] == 5800
        assert lb[1]["nama"] == "Nova Star" and lb[1]["skor"] == 3200

        # Validasi data tidak valid ditolak dengan 400
        bad = c.post("/api/leaderboard", json={"nama": "Dawud", "skor": -50, "wave": 1, "combo_maks": 1})
        assert bad.status_code == 400

        # Batas maksimal Top 10
        for i in range(12):
            c.post("/api/leaderboard", json={"nama": f"Pilot {i}", "skor": 100 * (i + 1), "wave": 1, "combo_maks": 1})
        lb_cap = c.get("/api/leaderboard").get_json()["leaderboard"]
        assert len(lb_cap) == 10 and lb_cap[0]["skor"] == 5800

        # Reset leaderboard
        c.delete("/api/leaderboard")
        assert c.get("/api/leaderboard").get_json()["leaderboard"] == []


def test_aset_3d_dan_versi_klasik():
    with tempfile.TemporaryDirectory() as tmp:
        c = buat_app(Path(tmp)).test_client()
        html = c.get("/").data
        assert b"three" in html and b"/static/js/game.js" in html
        for aset in ("/static/js/game.js", "/static/js/models3d.js", "/static/js/audio.js", "/static/css/style.css"):
            res = c.get(aset)
            assert res.status_code == 200 and len(res.data) > 500, aset
            res.close()
        klasik = c.get("/klasik")
        assert klasik.status_code == 200 and b"STARLIGHT VANGUARD" in klasik.data


def test_profil_dan_reward():
    with tempfile.TemporaryDirectory() as tmp:
        c = buat_app(Path(tmp)).test_client()

        r = c.get("/api/profile?nama=Dawud").get_json()
        p = r["profile"]
        assert r["ok"] and p["credits"] == 0 and p["skin"] == "vanguard"
        assert p["upgrades"] == {"cannon": 1, "hull": 1, "engine": 1, "shield_cap": 0, "magnet": 1, "wingman": 0}
        assert p["unlocked_ultimates"] == ["hyperion"] and p["equipped_ultimate"] == "hyperion"
        assert set(r["catalog"]) == {"upgrades", "skins", "ultimates"}

        # Reward menambah kredit, high score & level tertinggi (tidak turun)
        p = c.post("/api/profile/reward", json={"nama": "Dawud", "credits": 900, "score": 12000, "level": 3}).get_json()["profile"]
        assert p["credits"] == 900 and p["high_score"] == 12000 and p["highest_level"] == 3
        p = c.post("/api/profile/reward", json={"nama": "dawud", "credits": 100, "score": 500, "level": 1}).get_json()["profile"]
        assert p["credits"] == 1000 and p["high_score"] == 12000 and p["highest_level"] == 3, "nama tidak peka huruf besar"

        # Tersimpan permanen di data/profiles.json
        disk = json.loads((Path(tmp) / "data" / "profiles.json").read_text(encoding="utf-8"))
        assert disk["dawud"]["credits"] == 1000

        # Validasi reward
        assert c.post("/api/profile/reward", json={"nama": "Dawud", "credits": -5}).status_code == 400
        assert c.post("/api/profile/reward", json={"nama": "Dawud", "credits": "abc"}).status_code == 400
        assert c.post("/api/profile/reward", json={"nama": "Dawud", "credits": 10**9}).status_code == 400


def test_shop_beli_dan_pakai():
    with tempfile.TemporaryDirectory() as tmp:
        c = buat_app(Path(tmp)).test_client()
        c.post("/api/profile/reward", json={"nama": "Vega", "credits": 2900, "score": 0, "level": 1})

        # Kredit kurang → 402, tidak ada yang berubah
        res = c.post("/api/shop/buy", json={"nama": "Vega", "kind": "ultimate", "item": "orbital"})
        assert res.status_code == 402
        assert c.get("/api/profile?nama=Vega").get_json()["profile"]["credits"] == 2900

        # Beli upgrade cannon 1→2 (300) dan skin crimson (800)
        res = c.post("/api/shop/buy", json={"nama": "Vega", "kind": "upgrade", "item": "cannon"}).get_json()
        assert res["ok"] and res["spent"] == 300 and res["profile"]["upgrades"]["cannon"] == 2
        res = c.post("/api/shop/buy", json={"nama": "Vega", "kind": "skin", "item": "crimson"}).get_json()
        assert res["profile"]["skin"] == "crimson" and res["profile"]["credits"] == 1800

        # Skin yang sama tidak bisa dibeli dua kali
        assert c.post("/api/shop/buy", json={"nama": "Vega", "kind": "skin", "item": "crimson"}).status_code == 409

        # Barang/jenis tidak dikenal
        assert c.post("/api/shop/buy", json={"nama": "Vega", "kind": "upgrade", "item": "warp"}).status_code == 400
        assert c.post("/api/shop/buy", json={"nama": "Vega", "kind": "pizza", "item": "cannon"}).status_code == 400

        # Batas level maksimal upgrade
        c.post("/api/profile/reward", json={"nama": "Vega", "credits": 20000, "score": 0, "level": 1})
        for _ in range(3):
            assert c.post("/api/shop/buy", json={"nama": "Vega", "kind": "upgrade", "item": "cannon"}).status_code == 200
        assert c.post("/api/shop/buy", json={"nama": "Vega", "kind": "upgrade", "item": "cannon"}).status_code == 409

        # Beli ultimate lalu ganti-ganti yang dipakai
        res = c.post("/api/shop/buy", json={"nama": "Vega", "kind": "ultimate", "item": "supernova"}).get_json()
        assert res["profile"]["equipped_ultimate"] == "supernova"
        assert c.post("/api/shop/equip", json={"nama": "Vega", "kind": "ultimate", "item": "hyperion"}).get_json()["profile"]["equipped_ultimate"] == "hyperion"
        assert c.post("/api/shop/equip", json={"nama": "Vega", "kind": "ultimate", "item": "orbital"}).status_code == 403
        assert c.post("/api/shop/equip", json={"nama": "Vega", "kind": "skin", "item": "solaris"}).status_code == 403
        assert c.post("/api/shop/equip", json={"nama": "Vega", "kind": "skin", "item": "vanguard"}).get_json()["profile"]["skin"] == "vanguard"
        assert c.post("/api/shop/equip", json={"nama": "Vega", "kind": "upgrade", "item": "cannon"}).status_code == 400


def test_profil_rusak_dipulihkan():
    with tempfile.TemporaryDirectory() as tmp:
        data = Path(tmp) / "data"
        data.mkdir()
        (data / "profiles.json").write_text(json.dumps({
            "lama": {"nama": "Lama", "credits": 50, "upgrades": {"cannon": 99}, "skin": "hantu"}
        }), encoding="utf-8")
        p = buat_app(Path(tmp)).test_client().get("/api/profile?nama=Lama").get_json()["profile"]
        assert p["credits"] == 50 and p["upgrades"]["cannon"] == 5 and p["upgrades"]["hull"] == 1
        assert p["skin"] == "vanguard"


def test_siap_hosting_statis():
    """index.html tanpa sintaks Jinja + katalog JSON sama dengan katalog server."""
    from app import KATALOG_SKIN, KATALOG_ULTIMATE, KATALOG_UPGRADE
    html = (ROOT_DIR / "templates" / "index.html").read_text(encoding="utf-8")
    assert "{{" not in html and "{%" not in html
    assert './static/js/game.js' in html and './static/css/style.css' in html
    kat = json.loads((ROOT_DIR / "static" / "katalog.json").read_text(encoding="utf-8"))
    assert kat["upgrades"] == KATALOG_UPGRADE and kat["skins"] == KATALOG_SKIN and kat["ultimates"] == KATALOG_ULTIMATE
    with tempfile.TemporaryDirectory() as tmp:
        c = buat_app(Path(tmp)).test_client()
        res = c.get("/static/katalog.json")
        assert res.status_code == 200
        res.close()


def test_mode_browser_node():
    """Jalankan test_apilokal.mjs bila Node.js terpasang (dilewati bila tidak ada)."""
    import shutil
    import subprocess
    node = shutil.which("node")
    if not node:
        print("  [SKIP] Node.js tidak ditemukan: uji mode browser dilewati")
        return
    hasil = subprocess.run([node, "test_apilokal.mjs"], cwd=ROOT_DIR, capture_output=True, text=True)
    assert hasil.returncode == 0, hasil.stderr or hasil.stdout
    print(hasil.stdout.rstrip())


if __name__ == "__main__":
    test_halaman_dan_leaderboard()
    print("  [PASS] Halaman Game, Leaderboard Top 10, Sanitasi Nama & Validasi API")
    test_aset_3d_dan_versi_klasik()
    print("  [PASS] Aset 3D (Three.js, JS, CSS) & versi 2D klasik")
    test_profil_dan_reward()
    print("  [PASS] Profil pilot, reward kredit tersimpan & validasi")
    test_shop_beli_dan_pakai()
    print("  [PASS] Hangar Shop: beli upgrade/skin/ultimate, batas level, equip & error")
    test_profil_rusak_dipulihkan()
    print("  [PASS] Profil lama/rusak dipulihkan dengan aman")
    test_siap_hosting_statis()
    print("  [PASS] Siap hosting statis: tanpa Jinja, katalog JSON = katalog server")
    test_mode_browser_node()
    print("\nSemua pengujian Projek 11 (STARLIGHT VANGUARD 3D) LULUS 100%!")
