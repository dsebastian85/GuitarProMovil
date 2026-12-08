// Almacenamiento de canciones dentro de la app (Origin Private File System).
//
// Estructura en OPFS:
//   songs/<id>/song.json
//   songs/<id>/audio.mp3
//   index.json            resumen de todas las canciones (para pintar la biblioteca)
//
// La importación recibe un mapa "ruta/relativa" -> función async que devuelve el
// archivo (Blob). Así da igual de dónde venga: selector de carpetas, <input
// webkitdirectory> o la carpeta Export/ de ejemplo servida en el PC.

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const FORMAT_VERSION = 1;

const root = () => navigator.storage.getDirectory();
const songsDir = async () => (await root()).getDirectoryHandle("songs", { create: true });

async function readJSON(dir, name) {
  const file = await (await dir.getFileHandle(name)).getFile();
  return JSON.parse(await file.text());
}

async function writeFile(dir, name, data) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(data);
  await w.close();   // se confirma de forma atómica al cerrar
}

// ------------------------------------------------------------ validación ---

export function validateSong(s) {
  if (!s || s.format !== "guitarpro-song") return "no es una canción de GuitarPro";
  if (s.format_version !== FORMAT_VERSION)
    return `formato versión ${s.format_version} no soportado (esta app lee la ${FORMAT_VERSION}); actualiza la app`;
  if (typeof s.id !== "string" || !ID_RE.test(s.id)) return "identificador no válido";
  if (typeof s.title !== "string" || !s.title) return "falta el título";
  if (!s.audio || !(s.audio.duration > 0)) return "falta la duración del audio";
  if (!s.tempo || ![2, 3, 4, 6].includes(s.tempo.beats_per_bar)) return "compás no válido";
  if (!Array.isArray(s.beats)) return "faltan los pulsos";
  if (!Array.isArray(s.chords) || !s.chords.length) return "faltan los acordes";
  if (s.lyrics !== null && !Array.isArray(s.lyrics)) return "letra no válida";
  return null;
}

function summary(s) {
  return {
    id: s.id, title: s.title, artist: s.artist || "", album: s.album || "",
    duration: s.audio.duration, bpm: s.tempo.bpm, time_signature: s.tempo.time_signature,
    has_lyrics: Array.isArray(s.lyrics) && s.lyrics.length > 0, exported_at: s.exported_at,
  };
}

// ------------------------------------------------------ fuentes de archivos ---

// Selector de carpetas (File System Access API)
export async function filesFromDirectoryHandle(dir) {
  const out = new Map();
  async function walk(d, prefix, depth) {
    for await (const [name, h] of d.entries()) {
      const p = prefix ? `${prefix}/${name}` : name;
      if (h.kind === "file") out.set(p, () => h.getFile());
      else if (depth < 3) await walk(h, p, depth + 1);
    }
  }
  await walk(dir, "", 0);
  return out;
}

// <input type="file" webkitdirectory>: la ruta incluye la carpeta elegida; se quita.
export function filesFromFileList(list) {
  const out = new Map();
  for (const f of list) {
    const p = f.webkitRelativePath || f.name;
    out.set(p.includes("/") ? p.slice(p.indexOf("/") + 1) : p, async () => f);
  }
  return out;
}

// Carpeta Export/ servida junto a la app (solo para probar en el PC)
export async function filesFromUrl(base) {
  const lib = await (await fetch(base + "library.json", { cache: "no-store" })).json();
  const out = new Map();
  const get = (p) => async () => {
    const r = await fetch(base + p, { cache: "no-store" });
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
    return r.blob();
  };
  for (const s of lib.songs) {
    const folder = s.path.slice(0, s.path.lastIndexOf("/") + 1);
    out.set(s.path, get(s.path));
    out.set(folder + "audio.mp3", get(folder + "audio.mp3"));
  }
  return out;
}

// ------------------------------------------------------------ importación ---

// Busca todas las carpetas con song.json + audio.mp3 (a cualquier profundidad, así
// funciona tanto si eliges la carpeta Export como la carpeta que la contiene).
export async function importSongs(files, onProgress = () => {}) {
  const res = { added: [], updated: [], unchanged: [], errors: [] };
  const dir = await songsDir();
  const songPaths = [...files.keys()]
    .filter((p) => p === "song.json" || p.endsWith("/song.json"))
    .sort();
  const seen = new Set();

  if (!songPaths.length) {
    res.errors.push("No hay ninguna canción (carpetas con song.json) en la carpeta elegida.");
    return res;
  }

  for (const [i, path] of songPaths.entries()) {
    const folder = path.slice(0, -"song.json".length);
    const label = folder.replace(/\/$/, "") || "(raíz)";
    onProgress(`Leyendo ${i + 1} de ${songPaths.length}: ${label}`);
    try {
      const songBlob = await files.get(path)();
      let song;
      try { song = JSON.parse(await songBlob.text()); }
      catch { throw new Error("song.json no es un JSON válido"); }
      const err = validateSong(song);
      if (err) throw new Error(err);
      if (seen.has(song.id)) throw new Error(`id "${song.id}" repetido en otra carpeta`);
      seen.add(song.id);
      const audioGet = files.get(folder + "audio.mp3");
      if (!audioGet) throw new Error("falta audio.mp3");

      const dest = await dir.getDirectoryHandle(song.id, { create: true });
      let prev = null;
      try { prev = await readJSON(dest, "song.json"); } catch { /* nueva */ }
      if (prev && prev.exported_at === song.exported_at) {
        try { await dest.getFileHandle("audio.mp3"); res.unchanged.push(song.title); continue; }
        catch { /* falta el audio: se vuelve a copiar */ }
      }

      onProgress(`Copiando ${i + 1} de ${songPaths.length}: ${song.title}`);
      // Primero el audio: una canción sin song.json se ignora, así una copia
      // interrumpida nunca deja una canción a medias en la biblioteca.
      await writeFile(dest, "audio.mp3", await audioGet());
      await writeFile(dest, "song.json", songBlob);
      (prev ? res.updated : res.added).push(song.title);
    } catch (e) {
      res.errors.push(`${label}: ${e.message}`);
    }
  }
  await rebuildIndex();
  if (navigator.storage.persist) await navigator.storage.persist().catch(() => {});
  return res;
}

// ---------------------------------------------------------- consultas ---

async function rebuildIndex() {
  const dir = await songsDir();
  const songs = [];
  for await (const [id, h] of dir.entries()) {
    if (h.kind !== "directory") continue;
    try {
      const s = await readJSON(h, "song.json");
      await h.getFileHandle("audio.mp3");
      if (!validateSong(s)) songs.push(summary(s));
    } catch { /* carpeta incompleta: se ignora */ }
  }
  songs.sort((a, b) => a.artist.localeCompare(b.artist, "es") || a.title.localeCompare(b.title, "es"));
  await writeFile(await root(), "index.json", JSON.stringify({ songs }));
  return songs;
}

export async function listSongs() {
  try { return (await readJSON(await root(), "index.json")).songs; }
  catch { return rebuildIndex(); }
}

export async function loadSong(id) {
  const dir = await (await songsDir()).getDirectoryHandle(id);
  const song = await readJSON(dir, "song.json");
  const err = validateSong(song);
  if (err) throw new Error(err);
  const audio = await (await dir.getFileHandle("audio.mp3")).getFile();
  return { song, audio };
}

export async function deleteSong(id) {
  await (await songsDir()).removeEntry(id, { recursive: true });
  await rebuildIndex();
}

export async function storageInfo() {
  if (!navigator.storage?.estimate) return null;
  const { usage, quota } = await navigator.storage.estimate();
  const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
  return { usage, quota, persisted };
}
