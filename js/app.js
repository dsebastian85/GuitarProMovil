// Biblioteca, importación y navegación entre vistas.
//   #/                 biblioteca
//   #/cancion/<id>     reproductor

import { importSongs, listSongs, storageInfo, filesFromDirectoryHandle,
  filesFromFileList, filesFromUrl } from "./storage.js";
import { openSong, closeSong } from "./player.js";
import { $, fmtTime, fmtMB, toast } from "./ui.js";

const EXAMPLE_BASE = "Export/";   // solo existe al servir la app desde el PC
let songs = [];
let fromLibrary = false;

// ------------------------------------------------------------ biblioteca ---

async function renderLibrary() {
  songs = await listSongs();
  const q = $("search").value.trim().toLocaleLowerCase("es");
  const list = $("songList");
  list.replaceChildren();
  $("search").hidden = songs.length < 2;
  $("empty").hidden = songs.length > 0;

  for (const s of songs) {
    if (q && !`${s.title} ${s.artist}`.toLocaleLowerCase("es").includes(q)) continue;
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = `#/cancion/${s.id}`;
    a.onclick = () => { fromLibrary = true; };
    const title = document.createElement("span");
    title.className = "title";
    title.textContent = s.title;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = [s.artist, fmtTime(s.duration), `${Math.round(s.bpm)} BPM`,
      s.time_signature, s.has_lyrics ? "letra" : ""].filter(Boolean).join(" · ");
    a.append(title, meta);
    li.append(a);
    list.append(li);
  }

  const info = await storageInfo();
  $("storageInfo").textContent = info
    ? `${songs.length} ${songs.length === 1 ? "canción" : "canciones"} · ${fmtMB(info.usage)} usados de ${fmtMB(info.quota)}`
    : "";
}

$("search").oninput = renderLibrary;

// ------------------------------------------------------------ importación ---

async function runImport(getFiles) {
  const status = $("importStatus");
  status.hidden = false;
  status.className = "status";
  status.textContent = "Leyendo la carpeta…";
  $("btnImport").disabled = true;
  try {
    const files = await getFiles();
    if (!files) { status.hidden = true; return; }
    const r = await importSongs(files, (msg) => { status.textContent = msg; });
    const parts = [];
    if (r.added.length) parts.push(`${r.added.length} nuevas`);
    if (r.updated.length) parts.push(`${r.updated.length} actualizadas`);
    if (r.unchanged.length) parts.push(`${r.unchanged.length} sin cambios`);
    status.className = "status " + (r.errors.length ? "warn" : "ok");
    status.replaceChildren(document.createTextNode(parts.join(", ") || "No se importó nada"));
    if (r.errors.length) {
      const ul = document.createElement("ul");
      for (const e of r.errors) { const li = document.createElement("li"); li.textContent = e; ul.append(li); }
      status.append(ul);
    }
    await renderLibrary();
  } catch (e) {
    status.className = "status warn";
    status.textContent = "Error al importar: " + e.message;
  } finally {
    $("btnImport").disabled = false;
  }
}

$("btnImport").onclick = () => {
  if ("showDirectoryPicker" in window) {
    runImport(async () => {
      try {
        const dir = await window.showDirectoryPicker({ id: "guitarpro", mode: "read", startIn: "music" });
        return filesFromDirectoryHandle(dir);
      } catch (e) {
        if (e.name === "AbortError") return null;          // el usuario canceló
        throw new Error(`${e.message}. Prueba con "Importar con otro método" (abajo).`);
      }
    });
  } else {
    $("dirInput").click();
  }
};

$("btnImportAlt").onclick = () => $("dirInput").click();

$("dirInput").onchange = (e) => {
  const list = [...e.target.files];
  e.target.value = "";
  if (list.length) runImport(async () => filesFromFileList(list));
};

$("btnExample").onclick = () => runImport(() => filesFromUrl(EXAMPLE_BASE));

// Botón de ejemplo solo cuando la app se sirve en el PC junto a la carpeta Export/
if (["localhost", "127.0.0.1"].includes(location.hostname)) {
  fetch(EXAMPLE_BASE + "library.json", { method: "HEAD", cache: "no-store" })
    .then((r) => { $("btnExample").hidden = !r.ok; })
    .catch(() => {});
}

// ------------------------------------------------------------- navegación ---

async function route() {
  const m = location.hash.match(/^#\/cancion\/([a-z0-9-]+)$/);
  if (m) {
    $("library").hidden = true;
    $("player").hidden = false;
    try {
      await openSong(m[1]);
    } catch {
      toast("Esa canción no está en el móvil");
      location.replace("#/");
    }
  } else {
    closeSong();
    $("player").hidden = true;
    $("library").hidden = false;
    renderLibrary();
  }
}

$("btnBack").onclick = () => {
  if (fromLibrary) { fromLibrary = false; history.back(); }
  else location.replace("#/");
};

window.addEventListener("hashchange", route);

// ---------------------------------------------------------------- inicio ---

if (!navigator.storage?.getDirectory) {
  $("unsupported").hidden = false;
  $("btnImport").disabled = true;
} else {
  route();
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
