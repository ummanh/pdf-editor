// Uygulamanın bütün dosyalarını saklar: ilk açılıştan sonra internet gerekmez. Sürüm ve liste build.js'ten gelir.
const CACHE = "pdf-editor-__VERSION__";
const INBOX = "pdf-editor-inbox"; // başka uygulamadan paylaşılan PDF
const OCR = "pdf-editor-ocr-__OCR__"; // yazı tanıma dosyaları büyük: yalnızca ilk kullanıldığında indirilir
const FILES = __FILES__;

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
