// STARLIGHT VANGUARD 3D — semua suara disintesis lewat Web Audio API (tanpa file audio).

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.muted = localStorage.getItem('sv3d_mute') === '1';
    this.musicOn = localStorage.getItem('sv3d_music') !== '0';
    this._lastPlay = {};
    this._bgmTimer = null;
    this._step = 0;
    this._nextTime = 0;
  }

  // Browser hanya mengizinkan audio setelah interaksi pengguna.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.8;
      this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.22;
      this.musicGain.connect(this.master);
      this._noise = this._buatNoise();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('sv3d_mute', m ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.03);
  }

  setMusic(on) {
    this.musicOn = on;
    localStorage.setItem('sv3d_music', on ? '1' : '0');
    if (on) this.startMusic(); else this.stopMusic();
  }

  _buatNoise() {
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Batasi suara yang sama agar tidak menumpuk (misal 20 laser per detik).
  _boleh(nama, jedaMs) {
    const now = performance.now();
    if (this._lastPlay[nama] && now - this._lastPlay[nama] < jedaMs) return false;
    this._lastPlay[nama] = now;
    return !!this.ctx && !this.muted;
  }

  _osc(tipe, f0, f1, durasi, vol, tujuan = this.sfxGain, mulai = 0) {
    const t = this.ctx.currentTime + mulai;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = tipe;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + durasi);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durasi);
    o.connect(g).connect(tujuan);
    o.start(t);
    o.stop(t + durasi + 0.02);
  }

  _noiseBurst(durasi, vol, freq = 1200, tipeFilter = 'lowpass', mulai = 0) {
    const t = this.ctx.currentTime + mulai;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise;
    const f = this.ctx.createBiquadFilter();
    f.type = tipeFilter;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.15), t + durasi);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durasi);
    src.connect(f).connect(g).connect(this.sfxGain);
    src.start(t);
    src.stop(t + durasi + 0.05);
  }

  laser() { if (this._boleh('laser', 55)) this._osc('square', 1400, 320, 0.09, 0.05); }
  plasma() { if (this._boleh('plasma', 70)) { this._osc('sawtooth', 900, 180, 0.13, 0.05); this._osc('sine', 1800, 600, 0.1, 0.03); } }
  enemyShot() { if (this._boleh('eshot', 90)) this._osc('triangle', 520, 260, 0.12, 0.035); }
  hit() { if (this._boleh('hit', 40)) this._osc('square', 220, 120, 0.05, 0.04); }
  coin() {
    if (!this._boleh('coin', 45)) return;
    this._osc('sine', 1320, 1320, 0.07, 0.07);
    this._osc('sine', 1760, 1760, 0.12, 0.06, this.sfxGain, 0.05);
  }
  pickup() { if (this._boleh('pickup', 80)) [660, 880, 1320].forEach((f, i) => this._osc('triangle', f, f, 0.12, 0.08, this.sfxGain, i * 0.06)); }
  dash() { if (this._boleh('dash', 100)) { this._noiseBurst(0.3, 0.25, 3000, 'bandpass'); this._osc('sine', 300, 900, 0.25, 0.05); } }
  hurt() { if (this._boleh('hurt', 120)) { this._osc('sawtooth', 300, 60, 0.35, 0.12); this._noiseBurst(0.25, 0.3, 900); } }
  shieldHit() { if (this._boleh('shield', 120)) this._osc('sine', 1200, 300, 0.3, 0.1); }
  explosion(besar = 1) {
    if (!this._boleh('expl', 50)) return;
    this._noiseBurst(0.35 + 0.3 * besar, 0.22 + 0.12 * besar, 1600 + 600 * besar);
    this._osc('sine', 140, 40, 0.3 + 0.2 * besar, 0.12 * besar);
  }
  bossSiren() {
    if (!this.ctx || this.muted) return;
    for (let i = 0; i < 3; i++) {
      this._osc('sawtooth', 420, 820, 0.45, 0.08, this.sfxGain, i * 0.6);
      this._osc('sawtooth', 820, 420, 0.15, 0.06, this.sfxGain, i * 0.6 + 0.45);
    }
  }
  laserWarn() { if (this._boleh('lwarn', 300)) this._osc('square', 880, 880, 0.5, 0.03); }
  laserSweep() { if (this._boleh('lsweep', 300)) { this._noiseBurst(1.4, 0.18, 2500, 'bandpass'); this._osc('sawtooth', 110, 70, 1.4, 0.08); } }
  bossExplosion() {
    if (!this.ctx || this.muted) return;
    for (let i = 0; i < 6; i++) this._noiseBurst(0.6, 0.35, 2200 - i * 250, 'lowpass', i * 0.18);
    this._osc('sine', 90, 25, 2.2, 0.25);
  }
  ultimate() {
    if (!this.ctx || this.muted) return;
    // "bass drop": nada turun dalam + sapuan noise + kord terang
    this._osc('sine', 220, 32, 1.6, 0.35);
    this._osc('sawtooth', 110, 28, 1.4, 0.12);
    this._noiseBurst(1.2, 0.3, 5000, 'bandpass');
    [523, 659, 784, 1046].forEach((f, i) => this._osc('triangle', f, f, 0.6, 0.05, this.sfxGain, 0.05 * i));
  }
  ready() { if (this._boleh('ready', 1000)) [784, 1046, 1318].forEach((f, i) => this._osc('sine', f, f, 0.18, 0.07, this.sfxGain, i * 0.08)); }
  chime() { if (this.ctx && !this.muted) [1046, 1318, 1568, 2093].forEach((f, i) => this._osc('sine', f, f, 0.35, 0.07, this.sfxGain, i * 0.07)); }
  error() { if (this.ctx && !this.muted) { this._osc('square', 200, 200, 0.12, 0.06); this._osc('square', 150, 150, 0.18, 0.06, this.sfxGain, 0.13); } }
  levelClear() { if (this.ctx && !this.muted) [523, 659, 784, 1046, 1318].forEach((f, i) => this._osc('triangle', f, f, 0.3, 0.08, this.sfxGain, i * 0.11)); }

  // ------------------------------------------------------- BGM synthwave ringan
  startMusic() {
    if (!this.ctx || !this.musicOn || this._bgmTimer) return;
    this._nextTime = this.ctx.currentTime + 0.1;
    this._step = 0;
    this._bgmTimer = setInterval(() => this._jadwalkan(), 50);
  }

  stopMusic() {
    clearInterval(this._bgmTimer);
    this._bgmTimer = null;
  }

  _jadwalkan() {
    const tempo = 104;
    const langkah = 60 / tempo / 4; // satu langkah = not 1/16
    // Progresi Am – F – C – G (synthwave klasik)
    const akar = [57, 53, 48, 55];
    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
    while (this._nextTime < this.ctx.currentTime + 0.25) {
      const s = this._step % 64;
      const bar = Math.floor(s / 16);
      const r = akar[bar];
      const t = this._nextTime;
      const k = this.ctx.currentTime;
      // Bass oktaf berdenyut tiap 1/8
      if (s % 2 === 0) this._nada('sawtooth', midi(r - 12 + (s % 4 === 2 ? 12 : 0)), langkah * 1.8, 0.16, t - k, 700);
      // Arpeggio akor tiap 1/16
      // Am = minor, F/C/G = mayor
      const pola = bar === 0 ? [0, 3, 7, 12, 7, 3] : [0, 4, 7, 12, 7, 4];
      const nadaArp = r + 12 + pola[s % 6];
      this._nada('square', midi(nadaArp), langkah * 0.8, 0.035, t - k, 2400);
      // Hi-hat & kick sederhana
      if (s % 4 === 0) this._kick(t - k);
      if (s % 2 === 1) this._hat(t - k);
      this._nextTime += langkah;
      this._step++;
    }
  }

  _nada(tipe, f, durasi, vol, mulai, cutoff) {
    const t = this.ctx.currentTime + Math.max(0, mulai);
    const o = this.ctx.createOscillator();
    const fl = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    o.type = tipe;
    o.frequency.value = f;
    fl.type = 'lowpass';
    fl.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durasi);
    o.connect(fl).connect(g).connect(this.musicGain);
    o.start(t);
    o.stop(t + durasi + 0.02);
  }

  _kick(mulai) {
    const t = this.ctx.currentTime + Math.max(0, mulai);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(this.musicGain);
    o.start(t);
    o.stop(t + 0.22);
  }

  _hat(mulai) {
    const t = this.ctx.currentTime + Math.max(0, mulai);
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    src.connect(f).connect(g).connect(this.musicGain);
    src.start(t, Math.random());
    src.stop(t + 0.05);
  }
}
