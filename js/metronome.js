// Metrónomo sincronizado con la canción mediante Web Audio.
// Adaptado de la app de escritorio (GuitarPro/web/metronome.js) al formato de
// exportación: los pulsos vienen como { t, n } y n = 1 es el "uno" (acentuado).
//
// El audio de la canción se enruta por el mismo AudioContext que los clics, así
// ambos comparten reloj y latencia de salida. Los clics se programan con
// antelación (~0,2 s) a partir de la lista de pulsos, teniendo en cuenta la
// velocidad. Ante un salto, cambio de velocidad o vuelta de bucle: reset().

const LOOKAHEAD = 0.2;   // segundos de canción programados por delante
const TICK_MS = 25;

export class Metronome {
  constructor(audio) {
    this.audio = audio;
    this.ctx = null;
    this.beats = [];
    this.on = false;
    this.volume = 0.8;      // volumen del clic (0–1,5)
    this.musicVolume = 1;   // volumen de la canción (0–1)
    this.latency = 0;       // ms, ajuste del usuario (+ = clic más tarde)
    this.loopEnd = null;    // no programar clics a partir de aquí (bucle A-B)
    this.next = -1;         // índice del próximo pulso a programar
    this.scheduled = [];
    this.anchor = null;     // correspondencia reloj de audio <-> tiempo de canción
    setInterval(() => this._tick(), TICK_MS);
  }

  // Debe llamarse desde un gesto del usuario (botón play)
  ensureContext() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      const src = this.ctx.createMediaElementSource(this.audio);
      this.music = this.ctx.createGain();
      this.music.gain.value = this.musicVolume;
      src.connect(this.music).connect(this.ctx.destination);
      this.out = this.ctx.createGain();
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  }

  setMusicVolume(v) {
    this.musicVolume = v;
    if (this.music) this.music.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setBeats(beats) {
    this.beats = beats;
    this.reset();
  }

  reset() {
    for (const n of this.scheduled) { try { n.stop(); } catch { /* ya terminó */ } }
    this.scheduled = [];
    this.next = -1;
    this.anchor = null;
  }

  // Tiempo de canción estimado ahora, suavizado con el reloj de audio
  _songNow() {
    const a = this.audio, now = this.ctx.currentTime, rate = a.playbackRate;
    const real = a.currentTime;
    if (this.anchor && this.anchor.rate === rate) {
      const est = this.anchor.song + (now - this.anchor.ctx) * rate;
      if (Math.abs(est - real) < 0.04) return est;
    }
    this.anchor = { ctx: now, song: real, rate };
    return real;
  }

  _tick() {
    const a = this.audio;
    if (!this.on || !this.ctx || a.paused || a.seeking || !this.beats.length) return;
    if (this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const rate = a.playbackRate;
    const t = this._songNow();
    if (this.next < 0) {
      let i = 0;
      while (i < this.beats.length && this.beats[i].t < t - 0.005) i++;
      this.next = i;
    }
    const horizon = t + LOOKAHEAD * rate;
    const loopEnd = this.loopEnd ?? Infinity;
    while (this.next < this.beats.length && this.beats[this.next].t < horizon) {
      const beat = this.beats[this.next];
      if (beat.t < loopEnd - 0.01) {
        const when = now + (beat.t - t) / rate + this.latency / 1000;
        if (when >= now - 0.005) this._click(Math.max(when, now), beat.n === 1);
      }
      this.next++;
    }
    this.scheduled = this.scheduled.filter((n) => n._end > now);
  }

  _click(when, accent) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "square";
    osc.frequency.value = accent ? 1568 : 1046;   // Sol6 acentuado / Do6 normal
    const peak = Math.min(0.95, this.volume * (accent ? 0.5 : 0.4));
    const decay = (accent ? 0.07 : 0.05) + Math.max(0, this.volume - 1) * 0.04;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    osc.connect(g).connect(this.out);
    osc.start(when);
    osc.stop(when + decay + 0.01);
    osc._end = when + decay + 0.01;
    this.scheduled.push(osc);
  }
}
