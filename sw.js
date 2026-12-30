// Uygulamanın bütün dosyalarını saklar: ilk açılıştan sonra internet gerekmez. Sürüm ve liste build.js'ten gelir.
const CACHE = "pdf-editor-2.2.0-1d62a8c85a";
const INBOX = "pdf-editor-inbox"; // başka uygulamadan paylaşılan PDF
const OCR = "pdf-editor-ocr-2863a091a0"; // yazı tanıma dosyaları büyük: yalnızca ilk kullanıldığında indirilir
const FILES = ["./","worker.js","buffer.js","src/engine.js","src/content.js","src/errors.js","src/diff.js","src/sheet.js","src/prices.js","src/fonts.js","src/fontnames.js","src/forms.js","src/marks.js","src/rows.js","src/shapes.js","src/scan.js","src/shrink.js","src/xlsx.js","zlib.js","src/words.js","app.js","tools.js","style.css","manifest.webmanifest","pictures.js","dialogs.js","fflate.js","mupdf/mupdf.js","mupdf/mupdf-wasm.js","mupdf/mupdf-wasm.wasm","icons/192.png","icons/512.png","icons/maskable.png","icons/apple.png","icons/logo.svg","fonts/Arimo-Regular.ttf","fonts/Arimo-Italic.ttf","fonts/Arimo-Bold.ttf","fonts/Arimo-BoldItalic.ttf","fonts/Tinos-Regular.ttf","fonts/Tinos-Italic.ttf","fonts/Tinos-Bold.ttf","fonts/Tinos-BoldItalic.ttf","fonts/Cousine-Regular.ttf","fonts/Cousine-Italic.ttf","fonts/Cousine-Bold.ttf","fonts/Cousine-BoldItalic.ttf","fonts/Carlito-Regular.ttf","fonts/Carlito-Italic.ttf","fonts/Carlito-Bold.ttf","fonts/Carlito-BoldItalic.ttf","lang/tr.json","lang/az.json","lang/en.json","lang/ru.json","lang/uk.json","lang/kk.json","lang/de.json","lang/fr.json","lang/es.json","lang/it.json","lang/pt.json","lang/pl.json","lang/list.json","licenses.txt"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "no-cache" })))));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("pdf-editor-") && ![CACHE, INBOX, OCR].includes(name)) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === "POST" && url.pathname.endsWith("/share")) return e.respondWith(receive(e.request));
  if (e.request.method !== "GET") return;
  if (url.pathname.includes("/ocr/")) return e.respondWith(heavy(e.request));
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});

async function heavy(request) {
  const c = await caches.open(OCR);
  const found = await c.match(request);
  if (found) return found;
  const r = await fetch(request);
  if (r.ok) await c.put(request, r.clone());
  return r;
}

async function receive(request) {
  const file = (await request.formData()).get("file");
  if (file instanceof File) {
    const c = await caches.open(INBOX);
    await c.put("file", new Response(file, { headers: { "x-name": encodeURIComponent(file.name) } }));
  }
  return Response.redirect("./?shared", 303);
}
