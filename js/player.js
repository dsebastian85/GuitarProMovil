// Reproductor: acorde actual y siguiente, letra, metrónomo, velocidad y bucle A-B.

import { Metronome } from "./metronome.js";
import { chordSVG, prettyChord } from "./chords.js";
import { loadSong, deleteSong } from "./storage.js";
import { $, fmtTime, toast } from "./ui.js";

const audio = $("audio");
audio.preservesPitch = true;
const metro = new Metronome(audio);

// ------------------------------------------------------------- ajustes ---

const SETTINGS_KEY = "gpm.settings";
const settings = Object.assign(
  { metroOn: true, metroVol: 0.8, musicVol: 1, latency: 0 },
  JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"),
);
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

metro.on = settings.metroOn;
metro.volume = settings.metroVol;
metro.musicVolume = settings.musicVol;
metro.latency = settings.latency;

// --------------------------------------------------------------- estado ---

let song = null;
let url = null;
let loopA = null, loopB = null;
let dragging = false;
let shown = {};
let wakeLock = null;

// ------------------------------------------------------------ búsquedas ---

// Último índice con arr[i][key] <= t (-1 si ninguno)
function lastAtOrBefore(arr, t, key) {
  let lo = 0, hi = arr.length - 1, r = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (arr[m][key] <= t) { r = m; lo = m + 1; } else hi = m - 1;
  }
  return r;
}

// Primer índice con arr[i].t > t (o >= t si inclusive)
function firstBeatAfter(beats, t, inclusive = false) {
  let lo = 0, hi = beats.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (inclusive ? beats[m].t < t : beats[m].t <= t) lo = m + 1; else hi = m;
  }
  return lo;
}

function nearestBeat(t) {
  const b = song.beats;
  if (!b.length) return t;
  const i = firstBeatAfter(b, t, true);
  const cands = [b[i - 1], b[i]].filter(Boolean);
  return cands.reduce((best, x) => (Math.abs(x.t - t) < Math.abs(best.t - t) ? x : best)).t;
}

// ------------------------------------------------------ abrir / cerrar ---

export async function openSong(id) {
  closeSong();
  const data = await loadSong(id);
  song = data.song;
  url = URL.createObjectURL(data.audio);
  audio.src = url;
  setSpeed(100);
  metro.setBeats(song.beats);
  clearLoop();

  $("pTitle").textContent = song.title;
  $("pArtist").textContent = [song.artist, song.album].filter(Boolean).join(" · ");
  $("seek").max = song.audio.duration;
  $("seek").value = 0;
  $("tDur").textContent = fmtTime(song.audio.duration);
  $("lyrics").hidden = !(Array.isArray(song.lyrics) && song.lyrics.length);
  $("beatDots").innerHTML = Array.from({ length: song.tempo.beats_per_bar },
    (_, i) => `<span class="dot${i === 0 ? " one" : ""}"></span>`).join("");

  shown = {};
  render(0);
  updatePlayButton();
  acquireWakeLock();
}

export function closeSong() {
  audio.pause();
  if (url) URL.revokeObjectURL(url);
  url = null;
  song = null;
  audio.removeAttribute("src");
  audio.load();
  $("menu").open && $("menu").close();
  releaseWakeLock();
}

// -------------------------------------------------------------- pintado ---

function render(t) {
  const { chords, beats, lyrics } = song;
  const bpb = song.tempo.beats_per_bar;

  // Acorde actual y siguiente
  const ci = Math.max(0, lastAtOrBefore(chords, t, "start"));
  const next = chords[ci + 1];
  if (ci !== shown.chord) {
    shown.chord = ci;
    $("chordNow").textContent = prettyChord(chords[ci].chord);
    $("diagNow").innerHTML = chordSVG(chords[ci].chord);
    $("chordNext").textContent = next ? prettyChord(next.chord) : "Fin";
    $("diagNext").innerHTML = next ? chordSVG(next.chord) : "";
  }

  // Cuenta atrás: pulsos con t < pulso < inicio del siguiente acorde
  let count = null;
  if (next) count = Math.max(0, firstBeatAfter(beats, next.start, true) - firstBeatAfter(beats, t));
  if (count !== shown.count) {
    shown.count = count;
    const el = $("countdown");
    el.classList.toggle("soon", count !== null && count <= bpb);
    el.innerHTML = count === null ? ""
      : count === 0 ? "<b>¡ya!</b>"
      : `<b>${count}</b> ${count === 1 ? "pulso" : "pulsos"}`;
  }

  // Pulso dentro del compás
  const bi = lastAtOrBefore(beats, t, "t");
  const n = bi >= 0 ? beats[bi].n : 0;
  if (bi !== shown.beat) {
    shown.beat = bi;
    [...$("beatDots").children].forEach((d, i) => d.classList.toggle("on", i + 1 === n));
  }

  // Letra
  if (Array.isArray(lyrics) && lyrics.length) {
    const li = lastAtOrBefore(lyrics, t, "t");
    if (li !== shown.lyric) {
      shown.lyric = li;
      const line = (i) => (i < 0 || i >= lyrics.length ? "" : lyrics[i].text || "♪");
      $("lyPrev").textContent = line(li - 1);
      $("lyNow").textContent = line(li);
      $("lyNext").textContent = line(li + 1);
    }
  }

  // Barra de progreso
  if (!dragging) $("seek").value = t;
  const sec = Math.floor(t);
  if (sec !== shown.sec) { shown.sec = sec; $("tCur").textContent = fmtTime(t); }
}

function frame() {
  if (song) render(dragging ? +$("seek").value : audio.currentTime);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ------------------------------------------------------------- bucle A-B ---

// Comprobación frecuente (no depende de que la pantalla se esté repintando)
setInterval(() => {
  if (song && loopB !== null && !audio.paused && !audio.seeking && audio.currentTime >= loopB) {
    audio.currentTime = loopA;
  }
}, 15);

function setLoopEnd(b) {
  loopB = b;
  metro.loopEnd = b;
  metro.reset();
}

function clearLoop() {
  loopA = null;
  setLoopEnd(null);
  updateLoopUI();
}

function updateLoopUI() {
  $("btnA").classList.toggle("active", loopA !== null);
  $("btnB").classList.toggle("active", loopB !== null);
  $("btnLoopClear").disabled = loopA === null;
  const region = $("loopRegion");
  if (loopA === null || !song) { region.hidden = true; $("loopInfo").textContent = ""; return; }
  const d = song.audio.duration;
  region.hidden = false;
  region.style.left = (loopA / d) * 100 + "%";
  region.style.width = loopB === null ? "3px" : ((loopB - loopA) / d) * 100 + "%";
  $("loopInfo").textContent = `A ${fmtTime(loopA)}` + (loopB === null ? "" : ` → B ${fmtTime(loopB)}`);
}

$("btnA").onclick = () => {
  if (!song) return;
  const t = nearestBeat(audio.currentTime);
  loopA = t;
  if (loopB !== null && loopB <= t + 0.2) setLoopEnd(null);
  updateLoopUI();
};

$("btnB").onclick = () => {
  if (!song) return;
  if (loopA === null) { toast("Marca primero el punto A"); return; }
  const t = nearestBeat(audio.currentTime);
  if (t <= loopA + 0.2) { toast("B tiene que ir después de A"); return; }
  setLoopEnd(t);
  if (audio.currentTime >= t) audio.currentTime = loopA;
  updateLoopUI();
};

$("btnLoopClear").onclick = clearLoop;

// ------------------------------------------------------------ transporte ---

function updatePlayButton() {
  const playing = !!song && !audio.paused;
  $("btnPlay").textContent = playing ? "❚❚" : "▶";
  $("btnPlay").setAttribute("aria-label", playing ? "Pausa" : "Reproducir");
}

$("btnPlay").onclick = async () => {
  if (!song) return;
  metro.ensureContext();
  if (!audio.paused) { audio.pause(); return; }
  if (audio.ended || audio.currentTime >= song.audio.duration - 0.05) audio.currentTime = loopA ?? 0;
  try { await audio.play(); } catch (e) { toast("No se pudo reproducir: " + e.message); }
};

const jump = (dt) => {
  if (!song) return;
  audio.currentTime = Math.min(Math.max(0, audio.currentTime + dt), song.audio.duration);
};
$("btnBack5").onclick = () => jump(-5);
$("btnFwd5").onclick = () => jump(5);

$("seek").addEventListener("input", () => { dragging = true; });
$("seek").addEventListener("change", (e) => {
  dragging = false;
  if (song) audio.currentTime = +e.target.value;
});

audio.addEventListener("play", () => { metro.reset(); updatePlayButton(); });
audio.addEventListener("pause", () => { metro.reset(); updatePlayButton(); });
audio.addEventListener("ended", updatePlayButton);
audio.addEventListener("seeking", () => metro.reset());
audio.addEventListener("seeked", () => metro.reset());
audio.addEventListener("ratechange", () => metro.reset());
audio.addEventListener("error", () => { if (song) toast("No se puede leer el audio de esta canción"); });

// ------------------------------------------------------------- velocidad ---

function setSpeed(pct) {
  pct = Math.min(125, Math.max(50, Math.round(pct / 5) * 5));
  audio.preservesPitch = true;
  audio.defaultPlaybackRate = pct / 100;   // se conserva si se recarga el audio
  audio.playbackRate = pct / 100;
  $("speed").value = pct;
  $("speedLbl").textContent = pct + " %";
}
$("speed").oninput = (e) => setSpeed(+e.target.value);
$("btnSlower").onclick = () => setSpeed(+$("speed").value - 5);
$("btnFaster").onclick = () => setSpeed(+$("speed").value + 5);
$("speedLbl").onclick = () => setSpeed(100);

// ------------------------------------------------------------ metrónomo ---

$("metroOn").checked = settings.metroOn;
$("metroVol").value = settings.metroVol;
$("metroOn").onchange = (e) => {
  metro.on = settings.metroOn = e.target.checked;
  metro.reset();
  saveSettings();
};
$("metroVol").oninput = (e) => {
  metro.volume = settings.metroVol = +e.target.value;
  saveSettings();
};

// ----------------------------------------------------------- menú (⋮) ---

$("musicVol").value = settings.musicVol;
$("latency").value = settings.latency;
const latencyLabel = () => {
  $("latencyLbl").textContent = (settings.latency > 0 ? "+" : "") + settings.latency + " ms";
};
latencyLabel();

$("musicVol").oninput = (e) => {
  settings.musicVol = +e.target.value;
  metro.setMusicVolume(settings.musicVol);
  saveSettings();
};
$("latency").oninput = (e) => {
  metro.latency = settings.latency = +e.target.value;
  metro.reset();
  latencyLabel();
  saveSettings();
};

$("btnMenu").onclick = () => {
  if (!song) return;
  const rows = [
    ["Álbum", song.album || "—"],
    ["Tempo medio", `${song.tempo.bpm} BPM`],
    ["Compás", song.tempo.time_signature],
    ["Duración", fmtTime(song.audio.duration)],
    ["Acordes", `${song.chords.filter((c) => c.chord !== "N").length} cambios`],
    ["Letra", Array.isArray(song.lyrics) && song.lyrics.length ? "sí" : "no"],
    ["Archivo original", song.audio.source_file || "—"],
    ["Exportada", new Date(song.exported_at).toLocaleString("es-ES")],
  ];
  const dl = $("songInfo");
  dl.replaceChildren();
  for (const [k, v] of rows) {
    const dt = document.createElement("dt"); dt.textContent = k;
    const dd = document.createElement("dd"); dd.textContent = v;
    dl.append(dt, dd);
  }
  $("menu").showModal();
};
$("btnMenuClose").onclick = () => $("menu").close();

$("btnDelete").onclick = async () => {
  if (!song) return;
  if (!confirm(`¿Eliminar "${song.title}" del móvil?\n\nLos archivos de tu carpeta no se tocan; puedes volver a importarla.`)) return;
  const { id, title } = song;
  $("menu").close();
  closeSong();
  await deleteSong(id);
  toast(`"${title}" eliminada`);
  location.replace("#/");
};

// ------------------------------------------- pantalla siempre encendida ---

async function acquireWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch { /* no disponible */ }
}
function releaseWakeLock() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && song) acquireWakeLock();
});
