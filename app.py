"""PROJEK 11: STARLIGHT VANGUARD 3D — Arcade Space Shooter 3D (Flask + Three.js).

Langsung klik tombol Run di editor atau jalankan di terminal:
    python app.py

Halaman:
    /        → versi 3D (Hangar Shop, Boss bertingkat, Ultimate)
    /klasik  → versi 2D lama (Canvas)

API:
    GET/POST/DELETE /api/leaderboard     → papan skor Top 10 (kompatibel versi lama)
    GET  /api/profile?nama=...            → profil pilot + katalog shop
    POST /api/profile/reward              → simpan kredit, skor & level hasil main
    POST /api/shop/buy                    → beli upgrade / skin / ultimate
    POST /api/shop/equip                  → pakai skin / ultimate yang sudah dibuka
"""

from __future__ import annotations

from copy import deepcopy
from datetime import datetime
import json
import os
from pathlib import Path
import re
import socket
import sys
import threading

from flask import Flask, jsonify, render_template, request

ROOT_DIR = Path(__file__).resolve().parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

_PEMBERSIH_NAMA = re.compile(r"[^A-Za-z0-9 _\-]")

# ---------------------------------------------------------------------------
# Katalog Hangar Shop: satu sumber di static/katalog.json, dibaca server (Flask)
# dan juga oleh browser saat game dimainkan tanpa server (hosting statis).
# "biaya" = harga untuk naik ke level berikutnya, berurutan dari level_min+1.
# ---------------------------------------------------------------------------
_KATALOG = json.loads((ROOT_DIR / "static" / "katalog.json").read_text(encoding="utf-8"))
KATALOG_UPGRADE: dict[str, dict] = _KATALOG["upgrades"]
KATALOG_SKIN: dict[str, dict] = _KATALOG["skins"]
KATALOG_ULTIMATE: dict[str, dict] = _KATALOG["ultimates"]
BATAS_REWARD_PER_KIRIM: int = _KATALOG["batas_reward_per_kirim"]  # pagar sederhana untuk ekonomi


def katalog_publik() -> dict:
    return {"upgrades": KATALOG_UPGRADE, "skins": KATALOG_SKIN, "ultimates": KATALOG_ULTIMATE}


def profil_baru(nama: str) -> dict:
    return {
        "nama": nama,
        "credits": 0,
        "high_score": 0,
        "highest_level": 1,
        "upgrades": {k: v["min"] for k, v in KATALOG_UPGRADE.items()},
        "unlocked_skins": ["vanguard"],
        "skin": "vanguard",
        "unlocked_ultimates": ["hyperion"],
        "equipped_ultimate": "hyperion",
    }


def rapikan_profil(p: dict, nama: str) -> dict:
    """Lengkapi field yang hilang (misal profil dari versi lama) dan jaga nilai tetap sah."""
    dasar = profil_baru(nama)
    for k, v in dasar.items():
        if k not in p:
            p[k] = deepcopy(v)
    for k, info in KATALOG_UPGRADE.items():
        try:
            lv = int(p["upgrades"].get(k, info["min"]))
        except (TypeError, ValueError):
            lv = info["min"]
        p["upgrades"][k] = max(info["min"], min(info["maks"], lv))
    p["unlocked_skins"] = [s for s in p["unlocked_skins"] if s in KATALOG_SKIN] or ["vanguard"]
    p["unlocked_ultimates"] = [u for u in p["unlocked_ultimates"] if u in KATALOG_ULTIMATE] or ["hyperion"]
    if p["skin"] not in p["unlocked_skins"]:
        p["skin"] = "vanguard"
    if p["equipped_ultimate"] not in p["unlocked_ultimates"]:
        p["equipped_ultimate"] = "hyperion"
    return p


def bersihkan_nama(raw) -> str:
    return _PEMBERSIH_NAMA.sub("", str(raw if raw is not None else "Pilot").strip())[:18].strip() or "Pilot"


def cari_port_kosong(mulai: int = 5005, batas: int = 5030) -> int:
    for port in range(mulai, batas + 1):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
    return mulai


def buat_app(root_dir: Path | None = None) -> Flask:
    base = Path(root_dir) if root_dir else ROOT_DIR
    folder_data = base / "data"
    folder_data.mkdir(parents=True, exist_ok=True)
    file_skor = folder_data / "leaderboard.json"
    file_profil = folder_data / "profiles.json"
    kunci = threading.Lock()

    app = Flask(
        __name__,
        template_folder=str(ROOT_DIR / "templates"),
        static_folder=str(ROOT_DIR / "static"),
    )

    # ----------------------------------------------------------- util file
    def tulis_aman(path: Path, data) -> None:
        sementara = path.with_suffix(path.suffix + ".tmp")
        sementara.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        os.replace(sementara, path)

    def baca_json(path: Path, bawaan):
        if not path.exists():
            return bawaan
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, type(bawaan)) else bawaan
        except (json.JSONDecodeError, OSError):
            return bawaan

    # ----------------------------------------------------------- leaderboard
    def baca_skor() -> list[dict]:
        return baca_json(file_skor, [])

    def simpan_skor(daftar: list[dict]) -> list[dict]:
        terurut = sorted(daftar, key=lambda x: (-x["skor"], -x["wave"], x["waktu"]))[:10]
        tulis_aman(file_skor, terurut)
        return terurut

    # ----------------------------------------------------------- profil
    def ambil_profil(semua: dict, nama: str) -> dict:
        kunci_nama = nama.lower()
        if kunci_nama not in semua or not isinstance(semua[kunci_nama], dict):
            semua[kunci_nama] = profil_baru(nama)
        return rapikan_profil(semua[kunci_nama], semua[kunci_nama].get("nama", nama))

    def gagal(pesan: str, kode: int = 400):
        return jsonify({"ok": False, "error": pesan}), kode

    @app.route("/")
    def beranda():
        return render_template("index.html")

    @app.route("/klasik")
    def klasik():
        return render_template("klasik_2d.html")

    @app.route("/api/leaderboard", methods=["GET", "POST", "DELETE"])
    def api_leaderboard():
        if request.method == "GET":
            return jsonify({"ok": True, "leaderboard": baca_skor()})

        if request.method == "DELETE":
            with kunci:
                tulis_aman(file_skor, [])
            return jsonify({"ok": True, "leaderboard": []})

        payload = request.get_json(silent=True) or {}
        nama = bersihkan_nama(payload.get("nama", "Pilot"))

        try:
            skor = int(payload.get("skor", 0))
            wave = int(payload.get("wave", 1))
            combo_maks = int(payload.get("combo_maks", 1))
        except (TypeError, ValueError):
            return gagal("Data skor tidak valid.")

        if skor < 0 or wave < 1 or combo_maks < 1:
            return gagal("Nilai skor, wave, atau combo tidak valid.")

        with kunci:
            daftar = baca_skor()
            daftar.append({
                "nama": nama,
                "skor": skor,
                "wave": wave,
                "combo_maks": combo_maks,
                "waktu": datetime.now().strftime("%d/%m %H:%M"),
            })
            hasil = simpan_skor(daftar)
        return jsonify({"ok": True, "leaderboard": hasil})

    @app.route("/api/profile", methods=["GET"])
    def api_profile():
        nama = bersihkan_nama(request.args.get("nama", "Pilot"))
        with kunci:
            semua = baca_json(file_profil, {})
            profil = ambil_profil(semua, nama)
            tulis_aman(file_profil, semua)
        return jsonify({"ok": True, "profile": profil, "catalog": katalog_publik()})

    @app.route("/api/profile/reward", methods=["POST"])
    def api_reward():
        payload = request.get_json(silent=True) or {}
        nama = bersihkan_nama(payload.get("nama", "Pilot"))
        try:
            kredit = int(payload.get("credits", 0))
            skor = int(payload.get("score", 0))
            level = int(payload.get("level", 1))
        except (TypeError, ValueError):
            return gagal("Data reward tidak valid.")
        if kredit < 0 or skor < 0 or level < 1:
            return gagal("Kredit, skor, atau level tidak boleh negatif.")
        if kredit > BATAS_REWARD_PER_KIRIM:
            return gagal(f"Kredit per kiriman maksimal {BATAS_REWARD_PER_KIRIM}.")

        with kunci:
            semua = baca_json(file_profil, {})
            profil = ambil_profil(semua, nama)
            profil["credits"] += kredit
            profil["high_score"] = max(profil["high_score"], skor)
            profil["highest_level"] = max(profil["highest_level"], level)
            tulis_aman(file_profil, semua)
        return jsonify({"ok": True, "profile": profil, "added": kredit})

    @app.route("/api/shop/buy", methods=["POST"])
    def api_buy():
        payload = request.get_json(silent=True) or {}
        nama = bersihkan_nama(payload.get("nama", "Pilot"))
        jenis = str(payload.get("kind", ""))
        item = str(payload.get("item", ""))

        with kunci:
            semua = baca_json(file_profil, {})
            profil = ambil_profil(semua, nama)

            if jenis == "upgrade":
                info = KATALOG_UPGRADE.get(item)
                if not info:
                    return gagal("Upgrade tidak dikenal.")
                lv = profil["upgrades"][item]
                if lv >= info["maks"]:
                    return gagal(f"{info['nama']} sudah level maksimal.", 409)
                harga = info["biaya"][lv - info["min"]]
            elif jenis == "skin":
                info = KATALOG_SKIN.get(item)
                if not info:
                    return gagal("Skin tidak dikenal.")
                if item in profil["unlocked_skins"]:
                    return gagal("Skin ini sudah dimiliki.", 409)
                harga = info["harga"]
            elif jenis == "ultimate":
                info = KATALOG_ULTIMATE.get(item)
                if not info:
                    return gagal("Ultimate tidak dikenal.")
                if item in profil["unlocked_ultimates"]:
                    return gagal("Ultimate ini sudah dimiliki.", 409)
                harga = info["harga"]
            else:
                return gagal("Jenis barang harus upgrade, skin, atau ultimate.")

            if profil["credits"] < harga:
                return gagal(f"Kredit kurang: butuh {harga}, punya {profil['credits']}.", 402)

            profil["credits"] -= harga
            if jenis == "upgrade":
                profil["upgrades"][item] += 1
            elif jenis == "skin":
                profil["unlocked_skins"].append(item)
                profil["skin"] = item
            else:
                profil["unlocked_ultimates"].append(item)
                profil["equipped_ultimate"] = item
            tulis_aman(file_profil, semua)
        return jsonify({"ok": True, "profile": profil, "spent": harga})

    @app.route("/api/shop/equip", methods=["POST"])
    def api_equip():
        payload = request.get_json(silent=True) or {}
        nama = bersihkan_nama(payload.get("nama", "Pilot"))
        jenis = str(payload.get("kind", ""))
        item = str(payload.get("item", ""))

        with kunci:
            semua = baca_json(file_profil, {})
            profil = ambil_profil(semua, nama)
            if jenis == "skin":
                if item not in profil["unlocked_skins"]:
                    return gagal("Skin belum dibuka.", 403)
                profil["skin"] = item
            elif jenis == "ultimate":
                if item not in profil["unlocked_ultimates"]:
                    return gagal("Ultimate belum dibuka.", 403)
                profil["equipped_ultimate"] = item
            else:
                return gagal("Yang bisa dipakai hanya skin atau ultimate.")
            tulis_aman(file_profil, semua)
        return jsonify({"ok": True, "profile": profil})

    return app


app = buat_app(ROOT_DIR)

if __name__ == "__main__":
    port = cari_port_kosong(5005)
    print("=" * 62)
    print(f"  🚀 STARLIGHT VANGUARD 3D aktif di: http://127.0.0.1:{port}")
    print(f"     Versi 2D klasik       : http://127.0.0.1:{port}/klasik")
    print("  Tekan Ctrl+C di terminal untuk menghentikan server.")
    print("=" * 62)
    app.run(host="127.0.0.1", port=port, debug=False)
