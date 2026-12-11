# GuitarPro Móvil

Web app (PWA) para Android que reproduce las canciones analizadas por la app de
escritorio GuitarPro: acorde actual en grande con cuenta atrás y diagrama,
letra sincronizada, metrónomo con el "uno" acentuado, velocidad sin cambiar el
tono y bucle A-B. No analiza nada: lee los archivos que exporta la app de
escritorio (`library.json` y, por canción, `song.json` + `audio.mp3`), según el
contrato `FORMATO_EXPORTACION.md` del repositorio de GuitarPro.

Sin servidor propio, sin cuentas y sin dependencias: HTML, CSS y JavaScript.

## Publicar en GitHub Pages (una vez)

1. Crea un repositorio **público** en GitHub, p. ej. `GuitarProMovil`
   (GitHub Pages gratis solo funciona con repos públicos; el repo solo lleva
   el código, la carpeta `Export/` está en `.gitignore`).
2. Sube el contenido de esta carpeta:
   ```
   git init
   git add .
   git commit -m "Primera versión"
   git branch -M main
   git remote add origin https://github.com/<usuario>/GuitarProMovil.git
   git push -u origin main
   ```
3. En GitHub: **Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save**.
4. En un par de minutos estará en `https://<usuario>.github.io/GuitarProMovil/`.

Cada `git push` publica la nueva versión. La app la descarga entera al abrirla con
conexión y muestra el botón **Actualizar** en la biblioteca.

Los móviles detectan el cambio por el `VERSION` de `sw.js`, que pone solo un hook al
hacer commit. En cada copia nueva del repo hay que activarlo una vez:

```
git config core.hooksPath .githooks
```

## Instalar en el móvil

1. Abre la dirección anterior en **Chrome** para Android.
2. Menú ⋮ → **Añadir a pantalla de inicio** (o "Instalar aplicación").
3. A partir de ahí se abre como una app y funciona sin conexión.

## Añadir canciones

1. Copia la carpeta `Export` de GuitarPro al móvil, en **Música/GuitarPro**.
2. En la app pulsa **Importar** y elige esa carpeta. Las canciones se copian
   dentro de la app (almacenamiento privado del navegador).
3. Cuando añadas o reexportes canciones, cópialas a la misma carpeta y vuelve a
   pulsar **Importar**: solo se copian las nuevas o cambiadas (`exported_at`).

Si el selector de carpetas no funciona, usa **Importar con otro método** (abajo
en la biblioteca).

## Probar en el PC

```
cd GuitarProMovil
python -m http.server 8000
```

Abre `http://localhost:8000` en Chrome o Edge (F12 → vista de móvil). En local
aparece el botón **Cargar canciones de ejemplo**, que importa la carpeta
`Export/` de este directorio.

## Estructura

| Archivo | Qué hace |
|---|---|
| `index.html` | Vistas de biblioteca y reproductor |
| `js/app.js` | Biblioteca, importación y navegación |
| `js/player.js` | Reproductor: acordes, letra, bucle A-B, velocidad |
| `js/metronome.js` | Metrónomo con Web Audio (adaptado de la app de escritorio) |
| `js/chords.js` | Diagramas de acordes (copiado de la app de escritorio) |
| `js/storage.js` | Importación y almacenamiento (OPFS) |
| `sw.js` | Uso sin conexión |
