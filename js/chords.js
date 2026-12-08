// Copiado de la app de escritorio (GuitarPro/web/chords.js). Mantener sincronizado.
// Diagramas de acordes de guitarra (SVG).
// Formas: cuerdas 6ª → 1ª, -1 = no se toca, 0 = al aire, n = traste.

const NOTE_INDEX = { C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6,
  G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11 };

const OPEN = {
  C: [-1, 3, 2, 0, 1, 0], C7: [-1, 3, 2, 3, 1, 0], Cmaj7: [-1, 3, 2, 0, 0, 0],
  D: [-1, -1, 0, 2, 3, 2], Dm: [-1, -1, 0, 2, 3, 1], D7: [-1, -1, 0, 2, 1, 2],
  Dm7: [-1, -1, 0, 2, 1, 1], Dmaj7: [-1, -1, 0, 2, 2, 2],
  E: [0, 2, 2, 1, 0, 0], Em: [0, 2, 2, 0, 0, 0], E7: [0, 2, 0, 1, 0, 0],
  Em7: [0, 2, 0, 0, 0, 0], Emaj7: [0, 2, 1, 1, 0, 0],
  Fmaj7: [-1, -1, 3, 2, 1, 0],
  G: [3, 2, 0, 0, 0, 3], G7: [3, 2, 0, 0, 0, 1], Gmaj7: [3, 2, 0, 0, 0, 2],
  A: [-1, 0, 2, 2, 2, 0], Am: [-1, 0, 2, 2, 1, 0], A7: [-1, 0, 2, 0, 2, 0],
  Am7: [-1, 0, 2, 0, 1, 0], Amaj7: [-1, 0, 2, 1, 2, 0],
  B7: [-1, 2, 1, 2, 0, 2],
};

// Formas móviles relativas al traste de la cejilla
const E_SHAPE = { "": [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0],
  m7: [0, 2, 0, 0, 0, 0], maj7: [0, -1, 1, 1, 0, -1] };
const A_SHAPE = { "": [-1, 0, 2, 2, 2, 0], m: [-1, 0, 2, 2, 1, 0], 7: [-1, 0, 2, 0, 2, 0],
  m7: [-1, 0, 2, 0, 1, 0], maj7: [-1, 0, 2, 1, 2, 0] };

export function parseChord(name) {
  const m = /^([A-G](?:#|b)?)(.*)$/.exec(name || "");
  if (!m || !(m[1] in NOTE_INDEX)) return null;
  let q = m[2];
  if (!(q in E_SHAPE)) q = q.startsWith("m") && !q.startsWith("maj") ? "m" : "";
  return { root: m[1], rootIdx: NOTE_INDEX[m[1]], quality: q };
}

export function prettyChord(name) {
  if (!name || name === "N") return "—";
  return name.replace(/^([A-G])#/, "$1♯").replace(/^([A-G])b/, "$1♭");
}

export function chordShape(name) {
  const c = parseChord(name);
  if (!c) return null;
  const key = c.root + c.quality;
  // Acordes al aire (con nombres enarmónicos normalizados)
  for (const [k, frets] of Object.entries(OPEN)) {
    const o = parseChord(k);
    if (o.rootIdx === c.rootIdx && o.quality === c.quality) return { frets, barre: null };
  }
  const fE = (c.rootIdx - 4 + 12) % 12 || 12;
  const fA = (c.rootIdx - 9 + 12) % 12 || 12;
  const useE = fE <= fA;
  const f = useE ? fE : fA;
  const rel = (useE ? E_SHAPE : A_SHAPE)[c.quality];
  const frets = rel.map((r) => (r < 0 ? -1 : r + f));
  const from = useE ? 0 : 1;
  return { frets, barre: { fret: f, from, to: 5 }, key };
}

export function chordSVG(name) {
  const shape = chordShape(name);
  if (!shape) {
    return `<svg viewBox="0 0 200 240" class="diagram"><text x="100" y="125" text-anchor="middle"
      class="dg-none">${name === "N" ? "silencio" : "sin diagrama"}</text></svg>`;
  }
  const { frets, barre } = shape;
  const played = frets.filter((x) => x > 0);
  const maxF = played.length ? Math.max(...played) : 0;
  const minF = played.length ? Math.min(...played) : 1;
  const base = maxF <= 4 ? 1 : minF;
  const nFrets = 5;
  const x0 = 40, y0 = 50, w = 130, h = 170;
  const sx = w / 5, fy = h / nFrets;
  let s = `<svg viewBox="0 0 200 240" class="diagram">`;
  // trastes
  for (let i = 0; i <= nFrets; i++) {
    const y = y0 + i * fy;
    s += `<line x1="${x0}" y1="${y}" x2="${x0 + w}" y2="${y}" class="dg-fret${i === 0 && base === 1 ? " dg-nut" : ""}"/>`;
  }
  // cuerdas
  for (let i = 0; i < 6; i++) {
    const x = x0 + i * sx;
    s += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y0 + h}" class="dg-string"/>`;
  }
  if (base > 1) s += `<text x="${x0 - 12}" y="${y0 + fy / 2 + 7}" text-anchor="end" class="dg-base">${base}</text>`;
  // cejilla
  if (barre) {
    const y = y0 + (barre.fret - base + 0.5) * fy;
    const xa = x0 + barre.from * sx, xb = x0 + barre.to * sx;
    s += `<rect x="${xa - 11}" y="${y - 11}" width="${xb - xa + 22}" height="22" rx="11" class="dg-dot"/>`;
  }
  frets.forEach((f, i) => {
    const x = x0 + i * sx;
    if (f < 0) s += `<text x="${x}" y="${y0 - 14}" text-anchor="middle" class="dg-mark">×</text>`;
    else if (f === 0) s += `<circle cx="${x}" cy="${y0 - 21}" r="7" class="dg-open"/>`;
    else if (!(barre && f === barre.fret)) {
      const y = y0 + (f - base + 0.5) * fy;
      s += `<circle cx="${x}" cy="${y}" r="12" class="dg-dot"/>`;
    }
  });
  return s + "</svg>";
}
