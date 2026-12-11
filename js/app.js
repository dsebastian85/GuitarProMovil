// Biblioteca, importación y navegación entre vistas.
//   #/                 biblioteca
//   #/cancion/<id>     reproductor

import { importSongs, listSongs, deleteSong, storageInfo, filesFromDirectoryHandle,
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
    const del = document.createElement("button");
    del.className = "del";
    del.textContent = "✕";
    del.setAttribute("aria-label", `Eliminar ${s.title}`);
    del.onclick = () => removeSong(s);
    li.append(a, del);
    list.append(li);
  }

  const info = await storageInfo();
  $("storageInfo").textContent = info
    ? `${songs.length} ${songs.length === 1 ? "canción" : "canciones"} · ${fmtMB(info.usage)} usados de ${fmtMB(info.quota)}`
    : "";
}

$("search").oninput = renderLibrary;

// También desde aquí, para poder quitar una canción aunque no se pueda abrir
async function removeSong({ id, title }) {
  if (!confirm(`¿Eliminar "${title}" de la app?\n\nLos archivos de tu carpeta no se tocan; puedes volver a importarla.`)) return;
  try {
    await deleteSong(id);
    toast(`"${title}" eliminada`);
  } catch (e) {
    toast(`No se pudo eliminar: ${e.message}`, 8000);
  }
  renderLibrary();
}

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
    } catch (e) {
      console.warn(e);
      toast(e.name === "NotFoundError" ? "Esa canción no está en la app. Vuelve a importarla."
        : `No se pudo abrir la canción: ${e.message}`, 8000);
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

// ---------------------------------------------------------- actualizaciones ---

// La versión nueva se descarga entera en segundo plano (sw.js) y se ofrece en la
// biblioteca; nunca se cambia sola a mitad de una canción.
function offerUpdate(worker) {
  if ($("btnUpdate")) return;
  const b = document.createElement("button");
  b.id = "btnUpdate";
  b.className = "primary update";
  b.textContent = "Hay una versión nueva · Actualizar";
  b.onclick = () => {
    b.disabled = true;
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
    worker.postMessage("actualizar");
  };
  $("importStatus").before(b);
}

async function setupUpdates() {
  const sw = navigator.serviceWorker;
  if (location.hostname === "localhost") {   // en el PC, siempre los archivos del disco
    for (const r of await sw.getRegistrations()) await r.unregister();
    return;
  }
  const reg = await sw.register("sw.js");
  const check = () => { if (reg.waiting && sw.controller) offerUpdate(reg.waiting); };
  const watch = () => reg.installing?.addEventListener("statechange", check);
  reg.addEventListener("updatefound", watch);
  watch();   // la descarga puede haber empezado antes de llegar aquí
  check();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reg.update().catch(() => {});
  });
}

if ("serviceWorker" in navigator) setupUpdates().catch(() => {});
