// Uygulamanın bütün dosyalarını saklar: ilk açılıştan sonra internet gerekmez. Sürüm ve liste build.js'ten gelir.
const CACHE = "pdf-editor-__VERSION__";
const INBOX = "pdf-editor-inbox"; // başka uygulamadan paylaşılan PDF
const FILES = __FILES__;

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
