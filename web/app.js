// Telefon ekranı: dokunma, iki parmakla yakınlaştırma, sürükleme, kaydetme ve paylaşma.
const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};
let strings = {};
const t = (key, params = {}) => (strings[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => params[k] ?? m);

const view = $("view");
const GAP = 8; // sayfaların çevresindeki boşluk
let pages = []; // {el, base, sharp, width, height, items, near, drawn}
let zoom = 1; // 1: sayfa ekranın enine sığar
let fit = 1;
let version = 0; // belge her değiştiğinde artar
let doc = null; // {name, dirty}
let adding = false;
let active = null; // açık yazı veya form kutusu: {p, field, el, submit, initial, form?, seg?}
let committing = null;
let selected = null; // taşınacak öğe: {p, items, el}
let drag = null;
let pinch = null;

const k = () => fit * zoom; // bir punto kaç piksel
const toHex = (c) => "#" + c.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const fromHex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// ---- İletiler

let toastTimer;
function toast(text, error = false) {
  $("toast").textContent = text;
  $("toast").className = error ? "error" : "";
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), error ? 6000 : 3000);
}
$("toast").onclick = () => ($("toast").hidden = true);
const guard = (fn) => async (...args) => {
  try { return await fn(...args); } catch (e) { toast(e.message, true); }
};
/** Kısa işlerde görünmez; uzun sürerse dönen simge çıkar. */
async function wait(promise) {
  const timer = setTimeout(() => ($("busy").hidden = false), 250);
  try { return await promise; } finally { clearTimeout(timer); $("busy").hidden = true; }
}
/** Pencereyi açar; kapatan düğmenin değerini döndürür. */
function ask(id) {
  const d = $(id);
  d.returnValue = "";
  d.showModal();
  return new Promise((done) => d.addEventListener("close", () => done(d.returnValue), { once: true }));
}

// ---- Motor

const waiting = new Map();
let calls = 0;
const worker = new Worker("worker.js", { type: "module" });
let started = false;
let begin;
const ready = new Promise((done) => (begin = done)); // motor yüklenmeden gönderilen ileti kaybolur
const oldBrowser = () => { if (!started) toast(t("m.old"), true); };
worker.onerror = oldBrowser;
worker.onmessage = ({ data }) => {
  if (data.ready) { started = true; return begin(); }
  const { done, fail } = waiting.get(data.id);
  waiting.delete(data.id);
  if (!data.error) return done(data.ok);
  const { key, params, message } = data.error;
  fail(Object.assign(new Error(key ? t(key, params) : `${t("err.generic")}: ${message}`), { key }));
};
const api = new Proxy({}, {
  get: (_, name) => (...args) => new Promise((done, fail) => {
    const id = ++calls;
    waiting.set(id, { done, fail });
    ready.then(() => worker.postMessage({ id, name, args }));
  }),
});

// ---- Telefonda saklananlar: imzalar ve yarım kalan iş

const db = new Promise((done, fail) => {
  const r = indexedDB.open("pdf-editor", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("data");
  r.onsuccess = () => done(r.result);
  r.onerror = () => fail(r.error);
});
db.catch(() => {}); // gizli sekmede olmayabilir; uygulama saklamadan da çalışır
const store = async (mode, run) => {
  const tx = (await db).transaction("data", mode);
  const r = run(tx.objectStore("data"));
  return new Promise((done, fail) => { tx.oncomplete = () => done(r.result); tx.onerror = tx.onabort = () => fail(tx.error); });
};
const load = (key) => store("readonly", (s) => s.get(key));
const keep = (key, value) => store("readwrite", (s) => s.put(value, key));
const drop = (key) => store("readwrite", (s) => s.delete(key));

let backupTimer;
const backup = async () => {
  clearTimeout(backupTimer);
  backupTimer = null;
  if (!doc?.dirty) return;
  const { name } = doc;
  const bytes = await api.backup();
  if (doc?.dirty) await keep("backup", { name, bytes, time: Date.now() });
};
const scheduleBackup = () => { clearTimeout(backupTimer); backupTimer = setTimeout(() => backup().catch(() => {}), 1200); };
// Telefon arka plandaki uygulamayı habersiz kapatabilir
document.addEventListener("visibilitychange", () => { if (document.hidden && backupTimer) backup().catch(() => {}); });
window.addEventListener("beforeunload", (e) => { if (doc?.dirty) e.preventDefault(); });

// ---- Sayfaları gösterme

const setBox = (el, box) => ["--x0", "--y0", "--x1", "--y1"].forEach((n, i) => el.style.setProperty(n, box[i]));
function addBox(p, cls, box, tag = "div") {
  const el = make(tag, { className: `box ${cls}` });
  setBox(el, box);
  p.el.append(el);
  return el;
}

function paint(canvas, { width, height, data }) {
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
}

const observer = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const p = pages[e.target.dataset.i];
    if (p?.el !== e.target) continue;
    p.near = e.isIntersecting;
    if (p.near) draw(p);
    else { p.base.width = p.base.height = 0; p.sharp.hidden = true; p.sharp.width = 0; p.drawn = -1; } // bellek boşalsın
  }
}, { root: view, rootMargin: "700px" });

const draw = guard(async (p) => {
  if (p.drawn === version) return;
  const now = p.drawn = version;
  const i = pages.indexOf(p);
  const scale = Math.min(Math.max(fit * Math.min(devicePixelRatio, 3), 1), Math.sqrt(6e6 / (p.width * p.height)));
  const [img, items] = await Promise.all([api.pixels(i, scale, [0, 0, p.width, p.height]), api.items(i)]);
  if (now !== version || p.drawn !== now) return;
  paint(p.base, img);
  p.items = items;
  p.el.querySelectorAll(".fld").forEach((n) => n.remove());
  for (const f of items.fields) if (!f.locked) addBox(p, "fld", f.bbox);
});

/** Yakınlaştırınca ekranda görünen bölüm ayrıca net çizilir. */
const sharpen = guard(async () => {
  const at = version;
  const v = view.getBoundingClientRect();
  for (const [i, p] of pages.entries()) {
    if (!p.near) continue;
    const r = p.el.getBoundingClientRect();
    const px = 120; // kaydırınca hemen bulanıklaşmasın
    const cut = [Math.max(0, v.left - px - r.left), Math.max(0, v.top - px - r.top), Math.min(r.width, v.right + px - r.left), Math.min(r.height, v.bottom + px - r.top)].map((n) => n / k());
    if (zoom < 1.15 || cut[2] <= cut[0] || cut[3] <= cut[1]) { p.sharp.hidden = true; continue; }
    const img = await api.pixels(i, k() * Math.min(devicePixelRatio, 3), cut);
    if (at !== version || !pages.includes(p)) return;
    paint(p.sharp, img);
    p.sharpBox = img.box;
    setBox(p.sharp, img.box);
    p.sharp.hidden = false;
  }
});
let settle;
const settled = () => { clearTimeout(settle); settle = setTimeout(sharpen, 160); };
view.addEventListener("scroll", settled, { passive: true });

function refresh() {
  version++;
  sharpen();
  for (const p of pages) { p.items = null; if (p.near) draw(p); }
}

function layout() {
  if (!pages.length) return;
  fit = (view.clientWidth - 2 * GAP) / Math.max(...pages.map((p) => p.width));
  view.style.setProperty("--k", k());
}

function showPages(list) {
  observer.disconnect();
  $("pages")?.remove();
  $("home").hidden = true;
  pages = list.map(({ width, height }, i) => {
    const el = make("div", { className: "page" });
    el.dataset.i = i;
    el.setAttribute("aria-label", t("page", { n: i + 1 }));
    el.style.setProperty("--w", width);
    el.style.setProperty("--h", height);
    const p = { el, base: make("canvas"), sharp: make("canvas", { className: "box", hidden: true }), width, height, items: null, near: false, drawn: -1 };
    el.append(p.base, p.sharp);
    return p;
  });
  view.append(make("div", { id: "pages" }, ...pages.map((p) => p.el)));
  zoom = 1;
  view.scrollTo(0, 0);
  layout();
  for (const p of pages) observer.observe(p.el);
}

function setState(s) {
  $("undo").disabled = !s.canUndo;
  $("redo").disabled = !s.canRedo;
  doc.dirty = s.dirty;
  $("name").textContent = `${s.dirty ? "● " : ""}${doc.name}`;
}
function apply(s) {
  setState(s);
  deselect();
  refresh();
  if (s.dirty) scheduleBackup();
}

/** Alttaki bölüm: araçlar, yazı kutusu, taşıma veya yer seçme */
function bottom() {
  const now = active ? "editor" : selected ? "selbar" : adding ? "addbar" : "tools";
  for (const id of ["editor", "selbar", "addbar", "tools"]) $(id).hidden = id !== now;
}

// Klavye ekranın altını kapatır; uygulama kalan yere sığar
function fitScreen() {
  const v = window.visualViewport;
  if (v && v.scale <= 1.01) {
    document.documentElement.style.setProperty("--high", `${v.height}px`);
    document.documentElement.style.setProperty("--top", `${v.offsetTop}px`);
  }
  const el = active?.el ?? selected?.el;
  if (el && !drag) el.scrollIntoView({ block: "center", inline: "nearest" });
}
window.visualViewport?.addEventListener("resize", fitScreen);
window.visualViewport?.addEventListener("scroll", fitScreen);
let wide = 0;
new ResizeObserver(() => {
  if (view.clientWidth === wide || !pages.length) return;
  wide = view.clientWidth;
  layout();
  refresh();
}).observe(view);

// ---- İki parmakla yakınlaştırma

const middle = ([a, b]) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) });
/** Ekrandaki (x, y) noktasının altındaki yer sabit kalacak şekilde yakınlaştırır. */
function zoomTo(next, x, y, hold = null) {
  const point = hold ?? holdAt(x, y);
  zoom = Math.min(6, Math.max(1, next));
  view.style.setProperty("--k", k());
  const r = point.p.el.getBoundingClientRect();
  view.scrollLeft += r.left + point.x * k() - x;
  view.scrollTop += r.top + point.y * k() - y;
}
function holdAt(x, y) {
  const far = (p) => { const r = p.el.getBoundingClientRect(); return Math.max(r.top - y, y - r.bottom, 0); };
  const p = pages.reduce((a, b) => (far(b) < far(a) ? b : a));
  const r = p.el.getBoundingClientRect();
  return { p, x: (x - r.left) / k(), y: (y - r.top) / k() };
}
view.addEventListener("touchstart", (e) => {
  if (e.touches.length !== 2 || !pages.length) return;
  if (e.cancelable) e.preventDefault();
  endDrag();
  const m = middle(e.touches);
  pinch = { gap: m.gap, zoom, hold: holdAt(m.x, m.y) };
  view.classList.add("pinching"); // başlamış kaydırma dursun
}, { passive: false });
view.addEventListener("touchmove", (e) => {
  if (!pinch || e.touches.length !== 2) return;
  if (e.cancelable) e.preventDefault();
  const m = middle(e.touches);
  zoomTo(pinch.zoom * m.gap / pinch.gap, m.x, m.y, pinch.hold);
}, { passive: false });
const endPinch = (e) => {
  if (!pinch || e.touches.length > 1) return;
  pinch = null;
  view.classList.remove("pinching");
  settled();
};
view.addEventListener("touchend", endPinch);
view.addEventListener("touchcancel", endPinch);
document.addEventListener("gesturestart", (e) => e.preventDefault()); // iPhone sayfayı kendisi büyütmesin
view.addEventListener("wheel", (e) => {
  if (!e.ctrlKey || !pages.length) return;
  e.preventDefault();
  zoomTo(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
  settled();
}, { passive: false });

// ---- Dokunma

const pointOn = (p, e) => {
  const r = p.el.getBoundingClientRect();
  return [(e.clientX - r.left) / k(), (e.clientY - r.top) / k()];
};
/** Noktanın kutuya uzaklığı; içindeyse 0 */
const away = ([x, y], [x0, y0, x1, y1]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
/** Dokunulan öğe; parmak kalın olduğu için yakındaki de sayılır. */
function nearest(list, at) {
  const reach = 10 / k();
  let best = null;
  for (const m of list) {
    const d = away(at, m.bbox);
    if (d <= reach && (!best || d <= best.d)) best = { m, d };
  }
  return best?.m ?? null;
}

view.addEventListener("click", (e) => {
  const p = pages.find((x) => x.el.contains(e.target));
  if (!p || e.target.closest(".sel")) return;
  tap(p, pointOn(p, e));
});

/** Kutu yoksa beklemeden çalışır: iPhone klavyeyi yalnızca dokunuşun hemen ardından açar. */
const tap = guard((p, at) => {
  if (active) return commit();
  if (adding) { adding = false; return startAdd(p, at); }
  if (selected) return deselect();
  if (!p.items) return api.items(pages.indexOf(p)).then((items) => hit(p, at, items));
  return hit(p, at, p.items);
});

function hit(p, at, { texts, images, fields }) {
  const i = pages.indexOf(p);
  const field = nearest(fields.filter((f) => !f.locked), at);
  if (field) {
    if (field.type !== "check") return openForm(p, field);
    if (!field.radio || !field.value) return api.setField(i, field.id, !field.value).then(apply);
    return;
  }
  const text = nearest(texts, at);
  if (text) return openText(p, text, (value, opts) => api.replace(i, text.id, value, opts));
  const image = images.findLast((m) => away(at, m.bbox) === 0);
  if (image) select(p, [{ ...image, kind: "image" }]);
}

// ---- Yazı kutusu

function openSheet(p, box, field, submit, more = {}) {
  active = { p, field, submit, el: addBox(p, "sel", box), ...more };
  field.id = "field";
  field.setAttribute("aria-label", more.label || t("field"));
  $("fieldBox").replaceChildren(field);
  $("style").hidden = !more.seg;
  $("move").hidden = $("del").hidden = !more.seg?.text;
  $("next").hidden = !more.form;
  active.initial = JSON.stringify(readField());
  bottom();
  field.focus({ preventScroll: true });
  if (more.seg?.text) field.select?.();
  requestAnimationFrame(fitScreen);
}

function openText(p, seg, submit) {
  $("size").value = Math.round(seg.size * 10) / 10;
  $("color").value = toHex(seg.color);
  $("bold").setAttribute("aria-pressed", seg.bold);
  $("align").value = seg.align;
  const field = make("input", { value: seg.text, spellcheck: false, autocomplete: "off", enterKeyHint: "done" });
  field.setAttribute("autocapitalize", "off");
  field.setAttribute("autocorrect", "off");
  openSheet(p, seg.bbox, field, submit, { seg });
}

function startAdd(p, [x, y]) {
  const size = 11;
  const seg = { text: "", bbox: [x, y - size * 0.75, Math.min(p.width, x + 60), y + size * 0.25], size, color: [0, 0, 0], bold: false, align: "left" };
  openText(p, seg, (text, opts) => (text.trim() ? api.addText(pages.indexOf(p), x, y, text, opts) : null));
}

function openForm(p, form) {
  let field;
  if (form.type === "choice") {
    const list = form.options.includes(form.value) ? form.options : [form.value, ...form.options];
    field = make("select", {}, ...list.map((v) => new Option(v, v)));
  } else {
    field = make(form.multiline ? "textarea" : "input", { spellcheck: false, autocomplete: "off" });
    if (form.secret) field.type = "password";
    if (form.max) field.maxLength = form.max;
  }
  field.value = form.value;
  openSheet(p, form.bbox, field, (text) => api.setField(pages.indexOf(p), form.id, text), { form, label: form.label });
}

function readField() {
  const { field, seg } = active;
  if (!seg) return { text: field.value };
  const size = +$("size").value;
  return {
    text: field.value,
    opts: {
      size: size > 0 && Math.abs(size - seg.size) > 0.05 ? Math.min(size, 400) : seg.size,
      color: $("color").value === toHex(seg.color) ? seg.color : fromHex($("color").value),
      bold: $("bold").getAttribute("aria-pressed") === "true",
      align: $("align").value,
    },
  };
}

function closeSheet() {
  active?.field.blur();
  active?.el.remove();
  active = null;
  bottom();
}

/** Kutudaki değişikliği uygular. Hata olursa kutu açık kalır ve false döner. */
function commit() {
  if (committing) return committing;
  if (!active) return Promise.resolve(true);
  const { text, opts } = readField();
  if (JSON.stringify(readField()) === active.initial) { closeSheet(); return Promise.resolve(true); }
  committing = (async () => {
    try {
      const s = await wait(Promise.resolve(active.submit(text, opts)));
      closeSheet();
      if (s) apply(s);
      return true;
    } catch (e) {
      toast(e.message, true);
      return false;
    } finally {
      committing = null;
    }
  })();
  return committing;
}
const act = (fn) => guard(async (...args) => { if (await commit()) await fn(...args); });

$("editor").onsubmit = (e) => { e.preventDefault(); commit(); };
$("cancel").onclick = closeSheet;
$("del").onclick = () => { active.field.value = ""; commit(); };
$("bold").onclick = () => $("bold").setAttribute("aria-pressed", $("bold").getAttribute("aria-pressed") !== "true");
const resize = (d) => () => { $("size").value = Math.min(400, Math.max(1, (+$("size").value || active.seg.size) + d)); };
$("smaller").onclick = resize(-1);
$("bigger").onclick = resize(1);
// Düğmelere basınca klavye kapanıp ekran zıplamasın
$("editor").addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
$("editor").addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });

$("next").onclick = guard(async () => {
  const { p, form } = active;
  if (!(await commit())) return;
  const list = (await api.items(pages.indexOf(p))).fields.filter((f) => !f.locked && f.type !== "check");
  const next = list[list.findIndex((f) => f.id === form.id) + 1];
  if (next) openForm(p, next);
});

$("move").onclick = guard(async () => {
  const { p, seg } = active;
  const changed = JSON.stringify(readField()) !== active.initial;
  if (!(await commit())) return;
  const items = await api.items(pages.indexOf(p));
  const text = changed ? closest(items.texts, seg.bbox) : items.texts[seg.id];
  if (!text) return;
  // Yazının üstündeki vurgu da onunla gelir
  const [x0, y0, x1, y1] = text.bbox;
  const marks = items.shapes.filter((m) => m.type === "highlight" && away([(x0 + x1) / 2, (y0 + y1) / 2], m.bbox) === 0 && m.bbox[2] - m.bbox[0] < (x1 - x0) * 1.6 + 8);
  select(p, [{ ...text, kind: "text" }, ...marks.map((m) => ({ ...m, kind: "shape" }))]);
});

// ---- Seçme, taşıma, boyutlandırma

function select(p, items) {
  deselect();
  const el = addBox(p, "sel drag", items[0].bbox);
  const image = items[0].kind === "image";
  if (image) el.append(make("div", { className: "handle" }));
  el.addEventListener("pointerdown", startDrag);
  selected = { p, items, el };
  $("selReplace").hidden = !image;
  bottom();
  requestAnimationFrame(() => el.scrollIntoView({ block: "nearest", inline: "nearest" }));
}
function deselect() {
  endDrag();
  selected?.el.remove();
  selected = null;
  bottom();
}

const closest = (list, box) => list.reduce((a, b) => {
  const off = (m) => m.bbox.reduce((n, v, i) => n + Math.abs(v - box[i]), 0);
  return a && off(a) <= off(b) ? a : b;
}, null);
/** Değişiklikten sonra sıra numaraları değişmiş olabilir; öğe yerinden tanınır. */
async function reselect(p, items) {
  const all = await api.items(pages.indexOf(p));
  const found = items.map((m) => ({ ...closest(all[`${m.kind}s`], m.bbox), kind: m.kind }));
  if (!active && !selected && found[0].bbox) select(p, found);
}

/** Sayfa görüntüsünden bir parça; varsa net çizilmiş bölümden */
function piece(p, box) {
  const [bx0, by0, bx1] = p.sharp.hidden ? [0, 0, p.width] : p.sharpBox;
  const inside = !p.sharp.hidden && box[0] >= bx0 && box[1] >= by0 && box[2] <= bx1 && box[3] <= p.sharpBox[3];
  const [src, x, y, w] = inside ? [p.sharp, bx0, by0, bx1 - bx0] : [p.base, 0, 0, p.width];
  const s = src.width / w;
  const el = addBox(p, "ghost", box, "canvas");
  el.width = Math.max(1, Math.round((box[2] - box[0]) * s));
  el.height = Math.max(1, Math.round((box[3] - box[1]) * s));
  el.getContext("2d").drawImage(src, (box[0] - x) * s, (box[1] - y) * s, el.width, el.height, 0, 0, el.width, el.height);
  return el;
}

function startDrag(e) {
  if (drag || pinch || !selected || e.button > 0) return;
  e.preventDefault();
  const { p, items, el } = selected;
  const d = drag = { id: e.pointerId, p, items, from: pointOn(p, e), resize: !!e.target.closest(".handle"), box: null };
  el.setPointerCapture(e.pointerId);
  el.onpointermove = (ev) => { if (drag === d && ev.pointerId === d.id) moveDrag(d, pointOn(p, ev)); };
  el.onpointerup = guard(async (ev) => {
    if (drag !== d || ev.pointerId !== d.id) return;
    moveDrag(d, pointOn(p, ev));
    const { box, items: list } = d;
    if (!box) return endDrag();
    const [x0, y0] = list[0].bbox;
    const [dx, dy] = [box[0] - x0, box[1] - y0];
    const shift = (kind) => list.filter((m) => m.kind === kind).map((m) => ({ id: m.id, dx, dy }));
    const i = pages.indexOf(p);
    d.id = null; // sonuç gelene kadar parça yerinde görünsün
    try {
      apply(await wait(d.resize ? api.placeImage(i, list[0].id, box) : api.moveItems(i, { texts: shift("text"), images: shift("image"), shapes: shift("shape") })));
    } finally {
      endDrag();
    }
    await reselect(p, d.resize ? [{ ...list[0], bbox: box }] : list.map((m) => ({ ...m, bbox: m.bbox.map((v, n) => v + (n % 2 ? dy : dx)) })));
  });
  el.onpointercancel = () => { if (drag === d && d.id !== null) endDrag(); };
}

function endDrag() {
  if (!drag) return;
  drag.ghost?.remove();
  drag.p.el.querySelectorAll(".guide").forEach((n) => n.remove());
  drag = null;
}

function beginDrag(d) {
  const { p, items } = d;
  d.ghost = piece(p, items[0].bbox);
  const all = p.items ?? { texts: [], images: [] };
  // Hizalanacak yerler: diğer yazı ve resimler, sayfanın kenarları ve ortası
  const others = [...all.texts, ...all.images].filter((o) => away([o.bbox[0], o.bbox[1]], items[0].bbox) > 0.5 || Math.abs(o.bbox[2] - items[0].bbox[2]) > 0.5);
  others.push({ bbox: [0, 0, p.width, p.height] });
  d.lines = { x: [], y: [] };
  for (const { bbox: [a, b, c, e], dir, origin } of others) {
    for (const v of [a, (a + c) / 2, c]) d.lines.x.push({ v, from: b, to: e });
    for (const v of [b, (b + e) / 2, e]) d.lines.y.push({ v, from: a, to: c });
    if (dir?.[0] > 0.99) d.lines.y.push({ v: origin[1], from: a, to: c, base: true });
  }
}

/** En yakın hizaya kayma payı; 6 pikselden uzaksa 0 */
function snap(points, lines) {
  const limit = 6 / k();
  let best = null;
  for (const pt of points) for (const l of lines) {
    const d = l.v - pt.v;
    if (!!pt.base === !!l.base && Math.abs(d) <= limit && (best === null || Math.abs(d) < Math.abs(best) - 1e-6)) best = d;
  }
  return best ?? 0;
}

function moveDrag(d, now) {
  const { p, items: [m] } = d;
  let [dx, dy] = [now[0] - d.from[0], now[1] - d.from[1]];
  if (!d.box && Math.hypot(dx, dy) * k() < 5) return;
  if (!d.ghost) beginDrag(d);
  const [x0, y0, x1, y1] = m.bbox;
  const [w, h] = [x1 - x0, y1 - y0];
  const xs = (b) => (d.resize ? [b[2]] : [b[0], (b[0] + b[2]) / 2, b[2]]).map((v) => ({ v }));
  const base = m.kind === "text" && m.dir[0] > 0.99 ? m.origin[1] - y0 : null;
  const ys = (b) => [...(base === null ? [] : [{ v: b[1] + base, base: true }]), ...(d.resize ? [b[3]] : [b[1], (b[1] + b[3]) / 2, b[3]]).map((v) => ({ v }))];
  if (d.resize) {
    let f = Math.max(10 / Math.min(w, h), ((w + dx) * w + (h + dy) * h) / (w * w + h * h));
    const sx = snap([{ v: x0 + w * f }], d.lines.x);
    f += sx ? sx / w : snap([{ v: y0 + h * f }], d.lines.y) / h;
    d.box = [x0, y0, x0 + w * f, y0 + h * f];
  } else {
    // Sayfaya sığan öğe sayfanın dışına çıkmaz
    const clamp = (v, lo, hi, max) => (hi - lo >= max ? v : Math.min(Math.max(v, -lo), max - hi));
    dx = clamp(dx, x0, x1, p.width);
    dy = clamp(dy, y0, y1, p.height);
    const at = () => [x0 + dx, y0 + dy, x1 + dx, y1 + dy];
    dx += snap(xs(at()), d.lines.x);
    dy += snap(ys(at()), d.lines.y);
    d.box = at();
  }
  setBox(d.ghost, d.box);
  p.el.querySelectorAll(".guide").forEach((n) => n.remove());
  const guide = (points, lines, lo, hi, across) => {
    for (const pt of points) {
      const same = lines.filter((l) => !!l.base === !!pt.base && Math.abs(l.v - pt.v) < 0.05);
      if (!same.length) continue;
      const [from, to] = [Math.min(lo, ...same.map((l) => l.from)), Math.max(hi, ...same.map((l) => l.to))].map((v) => v * k());
      const n = make("div", { className: "guide" });
      const v = Math.round(pt.v * k()) - 1;
      n.style.cssText = across ? `top:${v}px;left:${from}px;height:2px;width:${to - from}px` : `left:${v}px;top:${from}px;width:2px;height:${to - from}px`;
      p.el.append(n);
      return;
    }
  };
  guide(xs(d.box), d.lines.x, d.box[1], d.box[3], false);
  guide(ys(d.box), d.lines.y, d.box[0], d.box[2], true);
}

$("selClose").onclick = deselect;
$("selDelete").onclick = guard(async () => {
  const { p, items } = selected;
  const ids = (kind) => items.filter((m) => m.kind === kind).map((m) => m.id);
  apply(await wait(api.deleteItems(pages.indexOf(p), { texts: ids("text"), images: ids("image"), shapes: ids("shape") })));
});

// ---- Resim, imza ve kaşe

/** Ekranda en çok yer kaplayan sayfa ve onun görünen bölümünün ortası */
function visible() {
  const v = view.getBoundingClientRect();
  const seen = (p) => { const r = p.el.getBoundingClientRect(); return Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top); };
  const p = pages.reduce((a, b) => (seen(b) > seen(a) ? b : a));
  const r = p.el.getBoundingClientRect();
  const mid = (lo, hi, from, to, max) => Math.min(max, Math.max(0, ((Math.max(lo, from) + Math.min(hi, to)) / 2 - lo) / k()));
  return { p, center: [mid(r.left, r.right, v.left, v.right, p.width), mid(r.top, r.bottom, v.top, v.bottom, p.height)] };
}
async function placePicture(bytes, max) {
  const { p, center } = visible();
  const s = await wait(api.addImage(pages.indexOf(p), bytes, center, max ?? [p.width * 0.6, p.height * 0.6]));
  apply(s);
  await reselect(p, [{ kind: "image", bbox: s.result }]);
}
const pick = (id) => { $(id).value = ""; $(id).click(); };

let imageGoal = "add";
$("addImage").onclick = () => { imageGoal = "add"; pick("imgFile"); };
$("selReplace").onclick = () => { imageGoal = "replace"; pick("imgFile"); };
$("imgFile").onchange = act(async () => {
  const file = $("imgFile").files[0];
  if (!file) return;
  const bytes = await wait(readImage(file));
  if (imageGoal === "add") return placePicture(bytes);
  if (selected?.items[0].kind !== "image") return;
  const { p, items } = selected;
  apply(await wait(api.replaceImage(pages.indexOf(p), items[0].id, bytes)));
  await reselect(p, items);
});

const stamps = async () => (await load("stamps").catch(() => null)) ?? [];
function showStamps(list) {
  for (const img of $("stampList").querySelectorAll("img")) URL.revokeObjectURL(img.src);
  $("stampEmpty").hidden = !!list.length;
  $("stampList").replaceChildren(...list.map(({ id, png }) => {
    const gone = make("button", { type: "button", className: "gone", onclick: guard(async () => {
      await keep("stamps", (await stamps()).filter((s) => s.id !== id));
      showStamps(await stamps());
    }) }, "✕");
    gone.setAttribute("aria-label", t("delete"));
    return make("div", {}, make("button", { type: "submit", value: id, className: "use" },
      make("img", { src: URL.createObjectURL(new Blob([png], { type: "image/png" })), alt: t("stamp.use") })), gone);
  }));
}
async function addStamp(png) {
  await keep("stamps", [...await stamps(), { id: String(Date.now()), png }]);
  navigator.storage?.persist?.(); // yer azalınca imzalar silinmesin
  showStamps(await stamps());
}
$("stamp").onclick = act(async () => {
  showStamps(await stamps());
  const id = await ask("stampDialog");
  const found = id && (await stamps()).find((s) => s.id === id);
  if (found) await placePicture(found.png, [160, 90]);
});
$("stampAdd").onclick = () => pick("stampFile");
$("stampFile").onchange = guard(async () => {
  const file = $("stampFile").files[0];
  if (file) await addStamp(await wait(stampPng(file, $("stampClean").checked)));
});

// Parmakla imza
let ink = null; // çizilen yerin sınırları
const pad = $("pad");
function clearPad() {
  const r = pad.getBoundingClientRect();
  const s = Math.max(2, devicePixelRatio);
  pad.width = r.width * s;
  pad.height = r.height * s;
  const g = pad.getContext("2d");
  g.lineCap = g.lineJoin = "round";
  g.lineWidth = 2.6 * s;
  g.strokeStyle = "#12265e";
  ink = null;
  $("padOk").disabled = true;
}
let pen = null;
const inkAt = (e) => {
  const r = pad.getBoundingClientRect();
  return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height];
};
pad.onpointerdown = (e) => { if (pen) return; e.preventDefault(); pad.setPointerCapture(e.pointerId); pen = { id: e.pointerId, at: inkAt(e) }; strokeTo(pen.at); };
pad.onpointermove = (e) => { if (pen?.id === e.pointerId) for (const x of e.getCoalescedEvents?.() ?? [e]) strokeTo(inkAt(x)); };
pad.onpointerup = pad.onpointercancel = (e) => { if (pen?.id === e.pointerId) pen = null; };
function strokeTo([x, y]) {
  const g = pad.getContext("2d");
  g.beginPath();
  g.moveTo(...pen.at);
  g.lineTo(x, y);
  g.stroke();
  ink ??= [x, y, x, y];
  ink = [Math.min(ink[0], x), Math.min(ink[1], y), Math.max(ink[2], x), Math.max(ink[3], y)];
  pen.at = [x, y];
  $("padOk").disabled = false;
}
$("padClear").onclick = clearPad;
$("stampDraw").onclick = guard(async () => {
  const answer = ask("padDialog");
  clearPad();
  if (await answer !== "ok" || !ink) return;
  const m = pad.getContext("2d").lineWidth;
  const [x0, y0] = [Math.max(0, ink[0] - m), Math.max(0, ink[1] - m)].map(Math.floor);
  const c = make("canvas", { width: Math.ceil(ink[2] + m) - x0, height: Math.ceil(ink[3] + m) - y0 });
  c.getContext("2d").drawImage(pad, -x0, -y0);
  const blob = await new Promise((done) => c.toBlob(done, "image/png"));
  await addStamp(new Uint8Array(await blob.arrayBuffer()));
});

// ---- Açma

/** Şifre gerekiyorsa sorup yeniden dener; vazgeçilirse null. */
async function openBytes(name, bytes, restored = false) {
  for (let password = null, wrong = false; ; wrong = true) {
    try {
      return await wait(api.open(bytes, password, restored));
    } catch (e) {
      if (!e.key?.startsWith("password.")) throw e;
      $("askName").textContent = name;
      $("askError").textContent = wrong ? t("ask.wrong") : "";
      $("askPass").value = "";
      const ok = await ask("askDialog") === "ok";
      password = $("askPass").value;
      $("askPass").value = "";
      if (!ok) return null;
    }
  }
}

async function openPdf(name, bytes, restored = false) {
  const s = await openBytes(name, bytes, restored);
  if (!s) return;
  doc = { name, dirty: false };
  deselect();
  adding = false;
  document.querySelector("footer").hidden = $("undo").hidden = $("redo").hidden = false;
  bottom();
  version++;
  showPages(s.pages);
  setState(s);
  if (!restored) await drop("backup").catch(() => {});
  const { texts, images, fields } = await api.items(0);
  if (!texts.length && !fields.length) toast(t(images.length ? "m.scan" : "none.text"), true);
}

/** Kaydedilmemiş değişiklik varsa sorar; devam edilebilirse true. */
async function canLeave() {
  if (!doc?.dirty) return true;
  const answer = await ask("leaveDialog");
  if (answer === "save") $("save").onclick();
  return answer === "no";
}

const chooseFile = act(async () => { if (await canLeave()) pick("pdfFile"); });
$("open").onclick = $("open2").onclick = chooseFile;
$("pdfFile").onchange = guard(async () => {
  const file = $("pdfFile").files[0];
  if (file) await openPdf(file.name, new Uint8Array(await file.arrayBuffer()));
});

// ---- Kaydetme ve paylaşma

let result = null; // hazırlanan dosyanın baytları
$("save").onclick = act(async () => {
  result = null;
  deselect();
  $("fileName").value = doc.name.replace(/\.pdf$/i, "") + (doc.name.includes(t("edited")) ? "" : ` - ${t("edited")}`);
  $("share").disabled = $("download").disabled = true;
  $("preparing").hidden = false;
  $("share").hidden = !navigator.canShare?.({ files: [new File([""], "a.pdf", { type: "application/pdf" })] });
  $("download").classList.toggle("primary", $("share").hidden);
  $("changesCount").textContent = "";
  $("changesList").replaceChildren();
  const closed = ask("saveDialog");
  try {
    const { texts } = await api.changes();
    if (texts.length) $("changesCount").textContent = t("changes.count", { n: texts.length });
    $("changesList").replaceChildren(...texts.slice(0, 200).map((c) => make("li", {}, make("del", {}, c.from ?? t("changes.new")), " → ", make("b", {}, c.to ?? t("changes.gone")))));
    result = await api.save();
  } catch (e) {
    $("saveDialog").close();
    throw e;
  }
  $("preparing").hidden = true;
  $("share").disabled = $("download").disabled = false;
  await closed;
  result = null;
});
const outFile = () => {
  const name = $("fileName").value.trim().replace(/[\\/:*?"<>|]/g, "-").replace(/\.pdf$/i, "") || "PDF";
  return new File([result], `${name}.pdf`, { type: "application/pdf" });
};
async function finished() {
  $("saveDialog").close();
  setState(await api.saved());
  clearTimeout(backupTimer);
  backupTimer = null;
  await drop("backup").catch(() => {});
  toast(t("saved"));
}
$("share").onclick = guard(async () => {
  try {
    await navigator.share({ files: [outFile()] });
  } catch (e) {
    if (e.name === "AbortError") return; // vazgeçildi
    throw e;
  }
  await finished();
});
$("download").onclick = guard(async () => {
  const file = outFile();
  const a = make("a", { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  await finished();
});
$("fileName").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("fileName").blur(); } };

$("undo").onclick = act(async () => { if (!$("undo").disabled) apply(await wait(api.undo())); });
$("redo").onclick = act(async () => { if (!$("redo").disabled) apply(await wait(api.redo())); });
$("add").onclick = () => { deselect(); adding = true; bottom(); };
$("addCancel").onclick = () => { adding = false; bottom(); };

// ---- Dil, ana ekrana ekleme, açılış

const json = async (file) => (await fetch(file)).json();
async function setLang(id) {
  strings = await json(`lang/${id}.json`);
  document.documentElement.lang = id;
  $("lang").value = id;
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll("[data-tip]")) el.setAttribute("aria-label", el.title = t(el.dataset.tip));
  for (const el of document.querySelectorAll("[data-hint]")) el.setAttribute("aria-label", t(el.dataset.hint));
}
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* gizli sekme */ } };
const recall = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
$("lang").onchange = guard(async () => { remember("lang", $("lang").value); await setLang($("lang").value); });
$("settings").onclick = act(() => { ask("settingsDialog"); });

let installer = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installer = e; $("install").hidden = false; });
window.addEventListener("appinstalled", () => ($("install").hidden = true));
$("install").onclick = () => { installer.prompt(); $("install").hidden = true; };
const apple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
$("installIos").hidden = !apple || matchMedia("(display-mode: standalone)").matches || !!navigator.standalone;

/** Başka uygulamadan "Paylaş" ile gönderilen PDF (Android) */
async function shared() {
  if (location.search) history.replaceState(null, "", "./");
  const c = await caches.open("pdf-editor-inbox");
  const r = await c.match("file");
  if (!r) return null;
  await c.delete("file");
  return { name: decodeURIComponent(r.headers.get("x-name")) || "PDF.pdf", bytes: new Uint8Array(await r.arrayBuffer()) };
}

guard(async () => {
  navigator.serviceWorker?.register("sw.js").catch(() => {});
  fitScreen();
  const langs = await json("lang/list.json");
  $("lang").replaceChildren(...langs.map((l) => new Option(l.name, l.id)));
  const wanted = [recall("lang"), ...navigator.languages.map((l) => l.toLowerCase().split("-")[0])];
  await setLang(wanted.find((id) => langs.some((l) => l.id === id)) ?? "en");
  const saved = await load("backup").catch(() => null);
  if (saved) {
    $("recoverText").textContent = t("recover.text", { name: saved.name, time: new Date(saved.time).toLocaleString(document.documentElement.lang) });
    const answer = await ask("recoverDialog");
    if (answer === "yes") return openPdf(saved.name, saved.bytes, true);
    if (answer === "no") await drop("backup");
  }
  const file = await shared();
  if (file) await openPdf(file.name, file.bytes);
})();
