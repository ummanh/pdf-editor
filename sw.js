// Uygulamanın bütün dosyalarını saklar: ilk açılıştan sonra internet gerekmez. Sürüm ve liste build.js'ten gelir.
const CACHE = "pdf-editor-2.1.1-9c11260f97";
const INBOX = "pdf-editor-inbox"; // başka uygulamadan paylaşılan PDF
const FILES = ["./","worker.js","buffer.js","src/engine.js","src/content.js","src/errors.js","src/diff.js","src/sheet.js","src/prices.js","src/fonts.js","src/fontnames.js","src/forms.js","src/marks.js","src/rows.js","src/shapes.js","src/shrink.js","app.js","style.css","manifest.webmanifest","pictures.js","mupdf/mupdf.js","mupdf/mupdf-wasm.js","mupdf/mupdf-wasm.wasm","icons/192.png","icons/512.png","icons/maskable.png","icons/apple.png","icons/logo.svg","fonts/Arimo-Regular.ttf","fonts/Arimo-Italic.ttf","fonts/Arimo-Bold.ttf","fonts/Arimo-BoldItalic.ttf","fonts/Tinos-Regular.ttf","fonts/Tinos-Italic.ttf","fonts/Tinos-Bold.ttf","fonts/Tinos-BoldItalic.ttf","fonts/Cousine-Regular.ttf","fonts/Cousine-Italic.ttf","fonts/Cousine-Bold.ttf","fonts/Cousine-BoldItalic.ttf","fonts/Carlito-Regular.ttf","fonts/Carlito-Italic.ttf","fonts/Carlito-Bold.ttf","fonts/Carlito-BoldItalic.ttf","lang/tr.json","lang/az.json","lang/en.json","lang/ru.json","lang/uk.json","lang/kk.json","lang/de.json","lang/fr.json","lang/es.json","lang/it.json","lang/pt.json","lang/pl.json","lang/list.json","licenses.txt"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "no-cache" })))));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("pdf-editor-") && name !== CACHE && name !== INBOX) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === "POST" && url.pathname.endsWith("/share")) return e.respondWith(receive(e.request));
  if (e.request.method === "GET") e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});

async function receive(request) {
  const file = (await request.formData()).get("file");
  if (file instanceof File) {
    const c = await caches.open(INBOX);
    await c.put("file", new Response(file, { headers: { "x-name": encodeURIComponent(file.name) } }));
  }
  return Response.redirect("./?shared", 303);
}
