// Telefonun ek ekranları: çizim, sayfalar, Excel, yazı tanıma, küçültme, resme çevirme, yazdırma, son açılanlar ve açılış.

// ---- Menü

$("more").onclick = act(() => { deselect(); ask("moreDialog"); });
// Önce menü kapanır, sonra basılan düğmenin işi başlar
$("moreDialog").addEventListener("click", (e) => { if (e.target.closest("button") || e.target === $("moreDialog")) $("moreDialog").close(); }, true);

/** Uzun sürebilen işlerde dönen simge çıkar. */
for (const name of ["priceColumns", "changePrices", "replaceText", "setTexts", "addMark", "removeMarks", "arrangePages", "rotatePages", "insertBlank", "extractPages", "excelOut", "excelIn"])
  local[name] = (...args) => wait(call(name)(...args));

const base = () => doc.name.replace(/\.pdf$/i, "");

/** Dosya seçtirir; vazgeçilirse boş liste. */
const chooseFiles = (id) => new Promise((done) => {
  $(id).onchange = () => done([...$(id).files]);
  $(id).oncancel = () => done([]);
  pick(id);
});

/** Hazırlanan dosyaları paylaşma veya telefona kaydetme penceresi. files: [[ad, baytlar, tür]] */
async function deliver(files, text) {
  const list = files.map(([name, bytes, type]) => new File([bytes], name.replace(/[\\/:*?"<>|]/g, "-"), { type }));
  $("outText").textContent = text;
  $("outShare").hidden = !navigator.canShare?.({ files: list });
  $("outSave").classList.toggle("primary", $("outShare").hidden);
  const finish = (run) => guard(async () => {
    if (await run(list) === false) return;
    $("outDialog").close();
    toast(t("saved"));
  });
  $("outShare").onclick = finish(shareFiles);
  $("outSave").onclick = finish(downloadFiles);
  await ask("outDialog");
}

// ---- Çizim

const drawColors = { line: "#d01818", rect: "#d01818", highlight: "#ffe600" };
let sketch = null; // çizilmekte olan şekil: {p, id, at, el, from, to, box}

function setMode(next) {
  endSketch();
  deselect();
  mode = next;
  const draws = DRAW.includes(mode);
  view.classList.toggle("drawing", draws);
  if (draws) {
    $("drawTitle").textContent = t(mode);
    $("drawColor").hidden = mode === "cover";
    $("coverColor").hidden = mode !== "cover";
    $("drawWidthBox").hidden = mode !== "line" && mode !== "rect";
    if (drawColors[mode]) $("drawColor").value = drawColors[mode];
  }
  bottom();
}
for (const b of document.querySelectorAll("[data-mode]")) b.onclick = act(() => setMode(b.dataset.mode));
$("drawClose").onclick = () => setMode(null);
$("drawColor").onchange = () => { drawColors[mode] = $("drawColor").value; if (mode !== "highlight") drawColors.line = drawColors.rect = $("drawColor").value; };
$("multi").onclick = act(() => { setMode(null); multi = true; toast(t("m.multiHint")); });

const drawWidth = () => Math.min(40, Math.max(0.25, +$("drawWidth").value || 1));

function endSketch() {
  sketch?.el.remove();
  sketch = null;
}

function updateSketch(g, now) {
  const [ax, ay] = g.from;
  let [bx, by] = [Math.min(Math.max(now[0], 0), g.p.width), Math.min(Math.max(now[1], 0), g.p.height)];
  if (mode === "line") {
    // Parmakla tam düz çizmek zordur: yataya veya dikeye yakın çizgi düzeltilir
    const [w, h] = [Math.abs(bx - ax), Math.abs(by - ay)];
    if (h < w * 0.09) by = ay;
    else if (w < h * 0.09) bx = ax;
  }
  g.to = [bx, by];
  g.box = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
  const { style } = g.el;
  const width = Math.max(1, drawWidth() * k());
  if (mode === "line") {
    setBox(g.el, [ax, ay, ax + Math.hypot(bx - ax, by - ay), ay]);
    style.height = `${width}px`;
    style.marginTop = `${-width / 2}px`;
    style.background = $("drawColor").value;
    style.transformOrigin = "0 50%";
    style.transform = `rotate(${Math.atan2(by - ay, bx - ax)}rad)`;
    return;
  }
  setBox(g.el, g.box);
  if (mode === "rect") style.border = `${width}px solid ${$("drawColor").value}`;
  else if (mode === "highlight") Object.assign(style, { background: $("drawColor").value, mixBlendMode: "multiply" });
  else Object.assign(style, { background: $("coverColor").value === "auto" ? "#8887" : $("coverColor").value, outline: "1px dashed #1a62d6" });
}

view.addEventListener("pointerdown", (e) => {
  if (!DRAW.includes(mode) || sketch || pinch || e.button > 0) return;
  const p = pages.find((x) => x.el.contains(e.target));
  if (!p) return;
  const at = pointOn(p, e);
  sketch = { p, id: e.pointerId, from: at, el: addBox(p, "sketch", [...at, ...at]) };
  view.setPointerCapture(e.pointerId);
  updateSketch(sketch, at);
});
view.addEventListener("pointermove", (e) => { if (sketch?.id === e.pointerId) updateSketch(sketch, pointOn(sketch.p, e)); });
view.addEventListener("pointercancel", (e) => { if (sketch?.id === e.pointerId) endSketch(); });
view.addEventListener("pointerup", guard(async (e) => {
  const g = sketch;
  if (g?.id !== e.pointerId) return;
  g.id = null; // sonuç gelene kadar çizim yerinde görünsün
  const [w, h] = [g.box[2] - g.box[0], g.box[3] - g.box[1]];
  const i = pages.indexOf(g.p);
  const cover = $("coverColor").value;
  try {
    if (mode === "line" ? Math.hypot(w, h) < 3 : w < 3 || h < 3) return;
    apply(await wait(mode === "cover" ? api.cover(i, g.box, cover === "auto" ? null : fromHex(cover))
      : api.addShape(i, mode, g.from, g.to, { color: fromHex($("drawColor").value), width: drawWidth() })));
  } finally {
    if (sketch === g) endSketch();
  }
}));

// ---- Bulunan yer

/** Bulunan yeri ekrana getirir. */
function showPlace({ page, bbox }) {
  const v = view.getBoundingClientRect();
  const r = pages[page].el.getBoundingClientRect();
  const [x, y] = [r.left + (bbox[0] + bbox[2]) / 2 * k(), r.top + (bbox[1] + bbox[3]) / 2 * k()];
  if (y < v.top + 30 || y > v.bottom - 30) view.scrollTop += y - (v.top + v.bottom) / 2;
  if (x < v.left + 20 || x > v.right - 20) view.scrollLeft += x - (v.left + v.right) / 2;
}

// ---- Sayfalar

const THUMB = 100; // küçük sayfanın eni
let picked = new Set(); // seçili sayfa sıraları
let thumbs = [];

const thumbObserver = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const th = thumbs[e.target.dataset.i];
    if (th?.el !== e.target) continue;
    th.visible = e.isIntersecting;
    if (th.visible) drawThumb(th);
  }
}, { root: $("thumbs"), rootMargin: "300px" });

const drawThumb = guard(async (th) => {
  if (th.version === version) return;
  const now = th.version = version;
  const p = pages[th.el.dataset.i];
  const img = await api.pixels(+th.el.dataset.i, THUMB / p.width * Math.min(devicePixelRatio, 2), [0, 0, p.width, p.height]);
  if (th.version === now) paint(th.canvas, img);
});

function buildThumbs() {
  if ($("pagesPanel").hidden) return;
  picked = new Set([...picked].filter((i) => i < pages.length));
  if (thumbs.length !== pages.length) {
    thumbObserver.disconnect();
    thumbs = pages.map((_, i) => {
      const canvas = make("canvas");
      const el = make("button", { type: "button", className: "thumb", onclick: () => { if (!picked.delete(i)) picked.add(i); markThumbs(); } }, canvas, make("span", {}, String(i + 1)));
      el.dataset.i = i;
      return { el, canvas, version: -1, visible: false };
    });
    $("thumbs").replaceChildren(...thumbs.map((th) => th.el));
    for (const th of thumbs) thumbObserver.observe(th.el);
  }
  thumbs.forEach((th, i) => {
    th.canvas.style.aspectRatio = `${pages[i].width} / ${pages[i].height}`;
    th.el.setAttribute("aria-label", t("page", { n: i + 1 }));
    if (th.visible) drawThumb(th);
  });
  markThumbs();
}
function markThumbs() {
  thumbs.forEach((th, i) => th.el.setAttribute("aria-pressed", picked.has(i)));
  const n = picked.size;
  $("pagesHint").textContent = n ? t("pages.picked", { n }) : t("m.pagesHint");
  for (const id of ["pgLeft", "pgRight", "pgEarlier", "pgLater", "pgDelete", "pgExtract"]) $(id).disabled = !n;
}
const pickedPages = () => [...picked].sort((a, b) => a - b);

$("pagesOpen").onclick = act(() => {
  setMode(null);
  picked.clear();
  $("pagesPanel").hidden = false;
  buildThumbs();
  thumbs[pages.indexOf(visible().p)].el.scrollIntoView({ block: "center" });
});
function closePages() {
  $("pagesPanel").hidden = true;
  const [first] = pickedPages();
  if (first !== undefined) view.scrollTop += pages[first].el.getBoundingClientRect().top - view.getBoundingClientRect().top - GAP;
  thumbObserver.disconnect();
  thumbs = [];
  $("thumbs").replaceChildren();
}
$("pagesClose").onclick = closePages;
$("pgLeft").onclick = guard(async () => apply(await api.rotatePages(pickedPages(), -90)));
$("pgRight").onclick = guard(async () => apply(await api.rotatePages(pickedPages(), 90)));

/** Seçili sayfalar bir sıra öne veya sona gider; aradaki boşluklar korunur. */
const shiftPages = (d) => guard(async () => {
  const order = pages.map((_, i) => i);
  const list = d < 0 ? pickedPages() : pickedPages().reverse();
  for (const i of list) {
    const at = order.indexOf(i);
    const other = order[at + d];
    if (other !== undefined && !picked.has(other)) [order[at], order[at + d]] = [other, i];
  }
  if (order.every((v, i) => v === i)) return;
  const s = await api.arrangePages(order);
  picked = new Set(order.flatMap((v, i) => (picked.has(v) ? [i] : [])));
  apply(s);
  thumbs[pickedPages().at(d < 0 ? 0 : -1)].el.scrollIntoView({ block: "nearest" });
});
$("pgEarlier").onclick = shiftPages(-1);
$("pgLater").onclick = shiftPages(1);
$("pgDelete").onclick = guard(async () => {
  const list = pickedPages();
  const s = await api.arrangePages(pages.map((_, i) => i).filter((i) => !list.includes(i)));
  picked.clear();
  apply(s);
  toast(t("pg.deleted", { n: list.length }), false, { label: t("undo"), run: () => $("undo").click() });
});
const insertAt = () => (pickedPages().at(-1) ?? pages.length - 1) + 1;
$("pgBlank").onclick = guard(async () => {
  const at = insertAt();
  const s = await api.insertBlank(at);
  picked = new Set([at]);
  apply(s);
  thumbs[at].el.scrollIntoView({ block: "nearest" });
});
$("pgInsert").onclick = guard(async () => {
  const files = await chooseFiles("insertFile");
  const first = insertAt();
  let at = first;
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const s = await withPassword(file.name, (password) => api.insertPdf(at, bytes, password));
    if (!s) continue;
    apply(s);
    at += s.result;
  }
  if (at === first) return;
  picked = new Set(Array.from({ length: at - first }, (_, n) => first + n));
  markThumbs();
  thumbs[first].el.scrollIntoView({ block: "nearest" });
  toast(t("pg.inserted", { n: at - first }));
});
$("pgExtract").onclick = guard(async () => {
  const list = pickedPages();
  const bytes = await api.extractPages(list);
  await deliver([[`${base()} - ${list.map((i) => i + 1).slice(0, 8).join(", ")}.pdf`, bytes, "application/pdf"]], t("pages.picked", { n: list.length }));
});

// ---- Excel

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
$("excelOut").onclick = act(async () => {
  const r = await api.excelOut({ page: t("excel.page"), item: t("excel.item") }, base());
  if (!r) return toast(t("price.none"), true);
  const name = `${base()} - ${t("excel.prices")}.xlsx`;
  await deliver([[name, r.bytes, XLSX]], t("excel.saved", { n: r.count, name }));
});
local.excelImport = async () => {
  const [file] = await chooseFiles("excelFile");
  return file ? api.excelIn(new Uint8Array(await file.arrayBuffer())) : null;
};

// ---- Yazı tanıma

let stopOcr = false;
/** İlk ziyarette dosyaları saklayan görevli henüz hazır değilse beklenir; yoksa inen yazı tanıma dosyaları saklanmazdı. */
async function keeper() {
  const found = await navigator.serviceWorker?.getRegistration();
  if (!found || navigator.serviceWorker.controller || found.active?.state === "activated") return;
  await Promise.race([
    new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true })),
    new Promise((done) => setTimeout(done, 20000)),
  ]);
}
async function readPages(list, langs) {
  stopOcr = false;
  await keeper();
  if (stopOcr) return null;
  const [{ default: { createWorker } }, { OCR_SCALE, PAGE, TABLE, toLines }] = await Promise.all([import("./ocr/tesseract.js"), import("./src/words.js")]);
  let done = 0;
  const reader = await createWorker(langs.join("+"), 1, {
    workerPath: "ocr/worker.js", corePath: "ocr", langPath: "ocr", workerBlobURL: false, cacheMethod: "none", gzip: true,
    logger: (m) => { if (m.status === "recognizing text") $("busyBar").value = (done + m.progress) / list.length; },
    errorHandler: () => {}, // hata recognize çağrısından da gelir
  });
  const found = [];
  try {
    for (const page of list) {
      if (stopOcr) return null;
      const scale = Math.min(OCR_SCALE, 5000 / Math.max(pages[page].width, pages[page].height));
      const { png, table } = await api.ocrImage(page, scale);
      await reader.setParameters({ tessedit_pageseg_mode: table ? TABLE : PAGE });
      const { data } = await reader.recognize(new Blob([png], { type: "image/png" }), {}, { blocks: true, text: false });
      found.push({ page, lines: toLines(data.blocks, scale) });
      $("busyBar").value = ++done / list.length;
    }
  } finally {
    await reader.terminate();
  }
  return stopOcr ? null : api.addOcr(found);
}
$("ocr").onclick = act(async () => {
  const now = pages.indexOf(visible().p);
  if (await ask("ocrDialog") !== "ok") return;
  const list = document.querySelector("[name=ocrScope]:checked").value === "all" ? pages.map((_, i) => i) : [now];
  const langs = [...$("ocrLangs").querySelectorAll(":checked")].map((c) => c.value);
  if (!langs.length) return $("ocr").onclick();
  remember("ocr", langs.join());
  const s = await withProgress(t("ocr.busy"), () => readPages(list, langs).catch((e) => {
    throw navigator.onLine ? e : new Error(t("m.offline"));
  }), () => { stopOcr = true; });
  if (!s) return;
  apply(s);
  toast(s.result ? t("ocr.done", { n: s.result }) : t("ocr.nothing"));
});

// ---- Küçültme, resme çevirme, resimlerden PDF, yazdırma

const sizeText = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 })} MB`);
$("shrink").onclick = act(async () => {
  if (await ask("shrinkDialog") !== "ok") return;
  const r = await withProgress(t("shrink.busy"), () => api.shrink(document.querySelector("[name=shrinkLevel]:checked").value));
  if (!r) return toast(t("shrink.useless"));
  const name = `${base()} - ${t("shrink.name")}.pdf`;
  await deliver([[name, r.bytes, "application/pdf"]], t("shrink.done", { from: sizeText(r.from), to: sizeText(r.bytes.length), name }));
});

/** Sayfaların görüntüleri; bellek dolmasın diye en uzun kenar sınırlıdır. */
async function pageImages(list, dpi, jpeg) {
  const out = [];
  for (const i of list) {
    out.push(await api.image(i, Math.min(dpi / 72, 5000 / Math.max(pages[i].width, pages[i].height)), jpeg));
    $("busyBar").value = out.length / list.length;
  }
  return out;
}
$("toImage").onclick = act(async () => {
  const now = pages.indexOf(visible().p);
  $("imagePage").textContent = t("ocr.page");
  if (await ask("imageDialog") !== "ok") return;
  const list = document.querySelector("[name=imageScope]:checked").value === "all" ? pages.map((_, i) => i) : [now];
  const ext = $("imageFormat").value;
  const images = await withProgress(t("toImage.busy"), () => pageImages(list, +$("imageDpi").value, ext === "jpg"));
  await deliver(images.map((bytes, n) => [`${base()} - ${list[n] + 1}.${ext}`, bytes, ext === "jpg" ? "image/jpeg" : "image/png"]), t("pages.picked", { n: list.length }));
});

$("fromImages").onclick = $("fromImages2").onclick = act(async () => {
  const files = await chooseFiles("pagesFile");
  if (!files.length || !(await canLeave())) return;
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const s = await wait((async () => {
    const list = [];
    for (const f of files) list.push(await readImage(f));
    return api.fromImages(list);
  })());
  await showDoc(`${t("fromImages.name")}.pdf`, s);
  doc.fresh = true;
  scheduleBackup();
});

$("print").onclick = act(async () => {
  const images = await withProgress(t("print.busy"), () => pageImages(pages.map((_, i) => i), 170, true));
  for (const img of $("printout").querySelectorAll("img")) URL.revokeObjectURL(img.src);
  const list = images.map((bytes) => make("img", { src: URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" })), alt: "" }));
  $("printout").replaceChildren(make("style", {}, `@page { size: ${pages[0].width}pt ${pages[0].height}pt; margin: 0; }`), ...list);
  await Promise.all(list.map((img) => img.decode()));
  window.print();
});

// ---- Son açılanlar: tarayıcı dosyayı yeniden bulamaz, bu yüzden birer kopyası telefonda saklanır

const RECENT = 5;
const recents = async () => (await load("recent").catch(() => null)) ?? [];
async function addRecent(name, bytes) {
  if (bytes.length > 40e6) return;
  const old = await recents();
  const next = [{ id: `recent-${Date.now()}`, name, time: Date.now() }, ...old.filter((r) => r.name !== name)].slice(0, RECENT);
  await keep(next[0].id, bytes);
  await keep("recent", next);
  for (const r of old) if (!next.some((n) => n.id === r.id)) await drop(r.id);
}
async function showRecent() {
  const list = await recents();
  $("recent").hidden = !list.length;
  $("recentList").replaceChildren(...list.map((r) => make("li", {}, make("button", { type: "button", onclick: guard(async () => {
    const bytes = await load(r.id);
    if (bytes) await openPdf(r.name, bytes);
  }) }, make("span", {}, r.name), make("small", {}, new Date(r.time).toLocaleDateString(document.documentElement.lang))))));
}
$("recentClear").onclick = guard(async () => {
  for (const r of await recents()) await drop(r.id);
  await drop("recent");
  await showRecent();
});

// ---- Açılış

guard(async () => {
  navigator.serviceWorker?.register("sw.js").catch(() => {});
  fitScreen();
  const { version: number, langs, currencies } = await json("lang/list.json");
  $("appVersion").textContent = `PDF Editor ${number}`;
  $("lang").replaceChildren(...langs.map((l) => new Option(l.name, l.id)));
  const wanted = [recall("lang"), ...navigator.languages.map((l) => l.toLowerCase().split("-")[0])];
  const lang = wanted.find((id) => langs.some((l) => l.id === id)) ?? "en";
  fillLists(langs, currencies, lang);
  const read = recall("ocr")?.split(",") ?? [...new Set([langs.find((l) => l.id === lang).ocr, "eng"])];
  for (const c of $("ocrLangs").querySelectorAll("input")) c.checked = read.includes(c.value);
  await setLang(lang);
  await showRecent();
  const saved = await load("backup").catch(() => null);
  if (saved) {
    $("recoverText").textContent = t("recover.text", { name: saved.name, time: new Date(saved.time).toLocaleString(lang) });
    const answer = await ask("recoverDialog");
    if (answer === "yes") return openPdf(saved.name, saved.bytes, true);
    if (answer === "no") await drop("backup");
  }
  const file = await shared();
  if (file) await openPdf(file.name, file.bytes);
})();
