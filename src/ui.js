const $ = (id) => document.getElementById(id);
let strings = {};
const t = (key, params = {}) => (strings[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => params[k] ?? m);
/** Ana programdaki işlemler: api.render(…), api.replace(…) */
const api = new Proxy({}, {
  get: (_, name) => async (...args) => {
    const r = await bridge.call(name, ...args);
    if (r.error) throw new Error(r.error);
    return r.ok;
  },
});
const view = $("view");
const MAC = navigator.platform.startsWith("Mac");
const PT = 96 / 72; // %100 yakınlaştırmada bir punto kaç piksel
let pages = []; // {el, img, width, height, stamp}
let zoom = 1;
let version = 0; // belge her değiştiğinde artar
let mode = null; // "edit" | "add" | DRAW içindekiler | null
const DRAW = ["line", "rect", "highlight", "cover"];
let active = null; // açık düzenleme kutusu
let committing = null;
let selected = null; // seçilenler: {p, items: [{kind: "text" | "image" | "shape", id, bbox, el}]}
let nudge = null; // ok tuşlarıyla biriken kaydırma: {dx, dy, timer}
let gesture = null; // basılı tutulan fare hareketi
let toastTimer;

const toHex = (c) => "#" + c.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const fromHex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/** action: {label, run} verilirse mesajda düğme çıkar. */
function toast(text, error = false, action = null) {
  const [label, button] = $("toast").children;
  label.textContent = text;
  button.hidden = !action;
  if (action) {
    button.textContent = action.label;
    button.onclick = () => { $("toast").hidden = true; action.run(); };
  }
  $("toast").className = error ? "error" : "";
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), action ? 15000 : error ? 7000 : 3000);
}

const guard = (fn) => async (...args) => {
  try { return await fn(...args); } catch (e) { toast(e.message.replace(/^Error: /, ""), true); }
};

function setState(s) {
  $("undo").disabled = !s.canUndo;
  $("redo").disabled = !s.canRedo;
  $("save").disabled = !s.dirty;
  $("saveAs").disabled = $("print").disabled = false;
  for (const b of document.querySelectorAll(".doc")) b.disabled = false;
  $("password").classList.toggle("toggle", s.password);
  $("password").setAttribute("aria-pressed", s.password);
}

/** Değişiklikten sonra düğmeleri, sayfaları ve görüntüyü yeniler. */
function apply(s) {
  setState(s);
  if (s.pages) setPages(s.pages);
  refresh();
}

function setMode(m) {
  deselect();
  mode = m;
  for (const b of document.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", b.dataset.mode === m);
  const drawing = DRAW.includes(m);
  view.classList.toggle("editing", m === "edit");
  view.classList.toggle("adding", m === "add");
  view.classList.toggle("drawing", drawing);
  $("drawbar").hidden = !drawing;
  if (!drawing) return;
  $("drawColorBox").hidden = m === "cover";
  $("drawWidthBox").hidden = m === "cover" || m === "highlight";
  $("coverColor").hidden = m !== "cover";
  $("drawColor").value = colors[m] ?? "#000000";
}
const colors = { line: "#d11a1a", rect: "#d11a1a", highlight: "#ffe14d" };

const observer = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const p = pages[e.target.dataset.i];
    if (!p || p.el !== e.target) continue;
    p.visible = e.isIntersecting;
    if (p.visible) draw(p);
  }
}, { root: view, rootMargin: "600px" });

const draw = guard(async (p) => {
  const i = pages.indexOf(p);
  const stamp = `${version}@${zoom}`;
  if (p.stamp === stamp) return;
  p.stamp = stamp;
  const [png, { texts, images, shapes, fields }] = await Promise.all([
    api.render(i, zoom * PT * devicePixelRatio), api.items(i),
  ]);
  if (p.stamp !== stamp) return; // bu sırada belge veya yakınlaştırma değişti
  const url = URL.createObjectURL(new Blob([png], { type: "image/png" }));
  const old = p.img.src;
  p.img.src = url;
  await p.img.decode().catch(() => {});
  if (old) URL.revokeObjectURL(old);
  p.el.querySelectorAll(".seg, .pic, .shp, .fld").forEach((n) => n.remove());
  const box = (cls, title, [x0, y0, x1, y1], pad) => {
    const d = document.createElement("div");
    const k = zoom * PT;
    d.className = cls;
    d.title = title;
    d.style.cssText = `left:${x0 * k - pad}px;top:${y0 * k}px;width:${(x1 - x0) * k + 2 * pad}px;height:${(y1 - y0) * k}px`;
    p.el.append(d);
  };
  for (const s of images) box("pic", t("pic.tip"), s.bbox, 0);
  for (const s of shapes) box("shp", "", s.bbox, 0);
  for (const s of texts) box("seg", t("seg.tip"), s.bbox, 2);
  for (const f of fields) if (!f.locked) box(`fld ${f.type}`, f.label, f.bbox, 0);
});

function layout() {
  for (const p of pages) {
    p.el.style.width = `${p.width * zoom * PT}px`;
    p.el.style.height = `${p.height * zoom * PT}px`;
    if (p.visible) draw(p);
  }
  placeSelection();
  $("zoom").textContent = `${Math.round(zoom * 100)}%`;
}

function refresh() {
  deselect();
  version++;
  for (const p of pages) if (p.visible) draw(p);
  documentChanged();
}

/** Sayfa sayısı veya boyu değiştiyse görünümü yeniden kurar. */
function setPages(list, fresh = false) {
  const same = !fresh && list.length === pages.length && list.every((s, i) => s.width === pages[i].width && s.height === pages[i].height);
  if (same) return;
  const top = view.scrollTop;
  observer.disconnect();
  for (const p of pages) if (p.img.src) URL.revokeObjectURL(p.img.src);
  view.replaceChildren();
  pages = list.map(({ width, height }, i) => {
    const el = document.createElement("div");
    el.className = "page";
    el.dataset.i = i;
    const img = document.createElement("img");
    img.alt = t("page", { n: i + 1 });
    el.append(img);
    view.append(el);
    const p = { el, img, width, height };
    el.addEventListener("mousedown", (e) => {
      if (!mode || e.button !== 0 || e.target.id === "field") return;
      e.preventDefault(); // odak yeni açılacak kutuda kalsın
      press(p, e);
    });
    return p;
  });
  layout();
  pages.forEach((p) => observer.observe(p.el));
  view.scrollTop = fresh ? 0 : top;
}

function show(doc) {
  if (!doc) return;
  closeField();
  deselect();
  setState(doc);
  setPages(doc.pages, true);
  setMode("edit");
  refresh();
  api.items(0).then(({ texts, images }) => {
    if (texts.length) return;
    if (images.length) toast(t("ocr.offer"), false, { label: t("ocr"), run: () => $("ocr").click() });
    else toast(t("none.text"), true);
  }, () => {});
}

function openField(p, s, submit, mark = null) {
  const k = zoom * PT;
  const field = document.createElement("input");
  field.id = "field";
  field.value = s.text;
  field.spellcheck = false;
  field.setAttribute("aria-label", t("field"));
  p.el.append(field);
  $("size").value = Math.round(s.size * 10) / 10;
  $("color").value = toHex(s.color);
  $("bold").setAttribute("aria-pressed", s.bold);
  $("align").value = s.align;
  $("del").hidden = $("rowAdd").hidden = $("rowDel").hidden = !s.text;
  $("unmark").hidden = !mark;
  $("bar").hidden = false;
  active = { field, p, s, submit, mark, initial: null };

  const place = () => {
    const size = (+$("size").value || s.size) * k;
    const [x0, y0, x1, y1] = s.bbox;
    const family = s.font.replace(/^[A-Z]{6}\+/, "").replace(/[,-].*$/, "").replace(/(PS)?MT$/, "");
    field.style.font = `${s.italic ? "italic " : ""}${$("bold").getAttribute("aria-pressed") === "true" ? "bold " : ""}${size}px "${family}", Arial, sans-serif`;
    field.style.color = $("color").value;
    field.style.textAlign = $("align").value;
    field.style.width = "0";
    const w = Math.max(field.scrollWidth + 8, (x1 - x0) * k + 10, 60);
    const h = Math.max((y1 - y0) * k + 4, size * 1.25);
    const a = $("align").value;
    const left = a === "center" ? ((x0 + x1) * k - w) / 2 : a === "right" ? x1 * k - w + 3 : x0 * k - 3;
    field.style.cssText += `;width:${w}px;height:${h}px;left:${left}px;top:${((y0 + y1) * k - h) / 2}px`;
  };
  active.place = place;
  active.initial = JSON.stringify(readField());
  field.oninput = place;
  place();
  field.focus({ preventScroll: true });
  field.select();
}

/** Form alanını yerinde doldurmak için kutu veya liste açar. */
function openFormField(p, f) {
  const k = zoom * PT;
  const [x0, y0, x1, y1] = f.bbox;
  const field = document.createElement(f.type === "choice" ? "select" : f.multiline ? "textarea" : "input");
  if (f.type === "choice") {
    const list = f.options.includes(f.value) ? f.options : [f.value, ...f.options];
    field.append(...list.map((v) => new Option(v, v)));
    field.onchange = () => commit();
  } else {
    if (f.secret) field.type = "password";
    if (f.max) field.maxLength = f.max;
    field.spellcheck = false;
  }
  field.id = "field";
  field.className = "form";
  field.value = f.value;
  field.setAttribute("aria-label", f.label || t("field"));
  const h = (y1 - y0) * k;
  field.style.cssText = `left:${x0 * k}px;top:${y0 * k}px;width:${(x1 - x0) * k}px;height:${h}px;font-size:${Math.max(9, Math.min(12 * k, h * 0.7))}px`;
  p.el.append(field);
  active = { field, p, form: f, initial: null, submit: (text) => api.setField(pages.indexOf(p), f.id, text) };
  active.initial = JSON.stringify(readField());
  field.focus({ preventScroll: true });
  field.select?.();
}

/** Sekme tuşu sıradaki form alanına geçer. */
async function nextFormField(back) {
  const { p, form } = active;
  if (!(await commit())) return;
  const list = (await api.items(pages.indexOf(p))).fields.filter((f) => !f.locked && f.type !== "check");
  const at = list.findIndex((f) => f.id === form.id) + (back ? -1 : 1);
  if (list[at]) openFormField(p, list[at]);
}

function readField() {
  if (active.form) return { text: active.field.value };
  const { field, s } = active;
  const size = +$("size").value;
  return {
    text: field.value,
    opts: {
      size: size > 0 && Math.abs(size - s.size) > 0.05 ? size : s.size,
      color: $("color").value === toHex(s.color) ? s.color : fromHex($("color").value),
      bold: $("bold").getAttribute("aria-pressed") === "true",
      align: $("align").value,
    },
  };
}

function closeField() {
  active?.field.remove();
  active = null;
  $("bar").hidden = true;
}

/** Yarım kalan her şeyi (ok tuşuyla kaydırma, açık kutu) uygular; yapılamazsa false. */
async function commit() {
  if (nudge) await flushNudge();
  return commitField();
}

/** Açık kutudaki değişikliği uygular. Hata olursa kutu açık kalır ve false döner. */
function commitField() {
  if (committing) return committing;
  if (!active) return Promise.resolve(true);
  const a = active;
  const now = readField();
  if (JSON.stringify(now) === a.initial) { closeField(); return Promise.resolve(true); }
  committing = (async () => {
    try {
      const s = await a.submit(now.text, now.opts);
      closeField();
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

const pointOn = (p, e) => {
  const r = p.el.getBoundingClientRect();
  return [(e.clientX - r.left) / (zoom * PT), (e.clientY - r.top) / (zoom * PT)];
};
const inside = ([x, y], [x0, y0, x1, y1], pad = 0) => x >= x0 - pad && x <= x1 + pad && y >= y0 && y <= y1;

const near = ([x, y], [[ax, ay], [bx, by]]) => {
  const len = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
  const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len));
  return Math.hypot(x - ax - k * (bx - ax), y - ay - k * (by - ay));
};
/** Çizgi ve kutu yalnızca çizgisinin yakınından tutulur; içindekilere tıklanabilsin. */
function onShape(at, s) {
  if (s.type === "line") return near(at, s.line) < 4;
  if (!inside(at, s.bbox, 3)) return false;
  const [x0, y0, x1, y1] = s.bbox;
  return s.type !== "rect" || Math.min(at[0] - x0, x1 - at[0], at[1] - y0, y1 - at[1]) < 6;
}
const tagged = ({ texts, images, shapes }) => [
  ...images.map((m) => ({ ...m, kind: "image" })), ...shapes.map((m) => ({ ...m, kind: "shape" })), ...texts.map((m) => ({ ...m, kind: "text" })),
];
const center = ([x0, y0, x1, y1]) => [(x0 + x1) / 2, (y0 + y1) / 2];
const union = (list) => list.map((m) => m.bbox).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
const isPicked = (p, m) => selected?.p === p && selected.items.some((s) => s.kind === m.kind && s.id === m.id);

/** Basınca ne olduğunu güncel belgeden bulur; kısa basış tıklama, hareket ederse sürükleme olur. */
function press(p, e) {
  if (gesture) return;
  const at = pointOn(p, e);
  const g = { p, at, now: at, screen: [e.clientX, e.clientY], moved: false, up: false, snap: true, square: e.shiftKey };
  gesture = g;
  const more = e.shiftKey || e.ctrlKey || e.metaKey;
  const resize = e.target.classList.contains("handle");
  g.ready = (async () => {
    const wasOpen = !!active;
    if (!(await commit())) return;
    if (DRAW.includes(mode)) { g.kind = "draw"; return; }
    if (mode === "add") {
      g.click = () => { if (!wasOpen) startAdd(p, ...at); };
      return;
    }
    const i = pages.indexOf(p);
    const items = await api.items(i);
    g.all = tagged(items);
    if (resize && selected) { g.kind = "resize"; g.items = selected.items; return; }
    const form = !more && items.fields.findLast((f) => !f.locked && inside(at, f.bbox));
    if (form) {
      g.click = guard(async () => {
        deselect();
        if (form.type !== "check") return openFormField(p, form);
        if (!form.radio || !form.value) apply(await api.setField(i, form.id, !form.value));
      });
      return;
    }
    const hit = g.all.findLast((m) => m.kind === "text" && inside(at, m.bbox, 2))
      ?? g.all.findLast((m) => m.kind === "shape" && onShape(at, m))
      ?? g.all.findLast((m) => m.kind === "image" && inside(at, m.bbox));
    const marquee = () => { g.kind = "marquee"; g.keep = more && selected?.p === p ? selected.items : []; };
    if (!hit) {
      g.click = more ? null : deselect;
      return marquee();
    }
    const picked = isPicked(p, hit);
    if (more) {
      g.click = () => {
        const rest = selected?.p === p ? selected.items : [];
        select(p, picked ? rest.filter((m) => m.kind !== hit.kind || m.id !== hit.id) : [...rest, hit]);
      };
      return marquee();
    }
    if (hit.kind === "text") {
      const mark = items.shapes.findLast((m) => m.type === "highlight" && inside(at, m.bbox));
      g.click = () => { deselect(); openField(p, hit, (text, opts) => api.replace(i, hit.id, text, opts), mark); };
    } else g.click = () => select(p, [hit]);
    // Sayfayı kaplayan resim (tarama, arka plan) yanlışlıkla kaymasın: önce seçilmeli
    const [x0, y0, x1, y1] = hit.bbox;
    if (hit.kind === "image" && !picked && (x1 - x0) * (y1 - y0) > p.width * p.height * 0.7) return marquee();
    g.kind = "move";
    g.items = picked ? selected.items : [hit];
    if (hit.kind === "text" && !picked) {
      // Yazının üstündeki vurgu da onunla gelir
      const w = x1 - x0;
      g.items.push(...g.all.filter((m) => m.type === "highlight" && inside(center(hit.bbox), m.bbox) && m.bbox[2] - m.bbox[0] < w * 1.6 + 8));
    }
  })();
  g.ready.then(() => { if (gesture === g && !g.up) track(g); }, (err) => { gesture = null; toast(err.message, true); });
}

function track(g) {
  if (!g.moved || !g.kind) return;
  if (!g.ghosts) beginDrag(g);
  if (g.kind === "draw") updateSketch(g);
  else if (g.kind === "marquee") updateMarquee(g);
  else updateDrag(g);
}

document.addEventListener("mousemove", (e) => {
  const g = gesture;
  if (!g || g.up) return;
  g.now = pointOn(g.p, e);
  g.snap = !e.altKey;
  g.square = e.shiftKey;
  g.moved ||= Math.hypot(e.clientX - g.screen[0], e.clientY - g.screen[1]) > 4;
  track(g);
});

document.addEventListener("mouseup", guard(async (e) => {
  const g = gesture;
  if (!g || g.up || e.button !== 0) return;
  g.now = pointOn(g.p, e);
  g.up = true;
  try {
    await g.ready;
    if (gesture !== g) return; // Esc ile bırakıldı
    if (!g.moved) return g.click?.();
    track(g);
    if (g.ghosts) await drop(g);
  } finally {
    endDrag(g);
  }
}));
window.addEventListener("blur", () => { if (gesture && !gesture.up) endDrag(gesture); });

function beginDrag(g) {
  const { p } = g;
  const k = zoom * PT;
  const make = (cls) => {
    const d = document.createElement("div");
    d.className = cls;
    p.el.append(d);
    return d;
  };
  if (g.kind === "draw") { g.ghosts = [make("sketch")]; return; }
  if (g.kind === "marquee") { deselect(); g.ghosts = [make("marquee")]; return; }
  // Sayfa görüntüsünün ilgili parçaları sürüklenir
  g.ghosts = g.items.map(() => {
    const d = make("ghost");
    d.style.backgroundImage = `url(${p.img.src})`;
    return d;
  });
  g.bbox = union(g.items);
  g.base = { w: p.width * k, h: p.height * k };
  document.body.classList.add("dragging");
  $("selbar").hidden = true;
  // Hizalanacak yerler: diğer yazı ve resimler, sayfanın kenarları ve ortası
  const others = g.all.filter((o) => !g.items.some((m) => m.kind === o.kind && m.id === o.id));
  others.push({ kind: "page", bbox: [0, 0, p.width, p.height] });
  g.lines = { x: [], y: [] };
  for (const o of others) {
    const [a, b, c, d] = o.bbox;
    for (const v of [a, (a + c) / 2, c]) g.lines.x.push({ v, from: b, to: d });
    for (const v of [b, (b + d) / 2, d]) g.lines.y.push({ v, from: a, to: c });
    if (o.kind === "text" && o.dir[0] > 0.99) g.lines.y.push({ v: o.origin[1], from: a, to: c, baseline: true });
  }
}

/** Kutunun kenar/orta çizgilerine en yakın hizayı bulur; 6 pikselden uzaksa yapışmaz. */
function snapAxis(points, lines) {
  let best = null;
  const limit = 6 / (zoom * PT);
  for (const pt of points) for (const l of lines) {
    if (!!pt.baseline !== !!l.baseline) continue;
    const d = l.v - pt.v;
    if (Math.abs(d) <= limit && (!best || Math.abs(d) < Math.abs(best) - 1e-6)) best = d;
  }
  return best;
}

const spanOf = (g) => {
  const [ax, ay] = g.at;
  let [bx, by] = g.now.map((v, i) => Math.min(Math.max(v, 0), i ? g.p.height : g.p.width));
  if (g.square && mode === "line") { if (Math.abs(bx - ax) > Math.abs(by - ay)) by = ay; else bx = ax; }
  return { from: [ax, ay], to: [bx, by], box: [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)] };
};
const setBox = (el, box) => {
  const [x0, y0, x1, y1] = box.map((v) => v * zoom * PT);
  Object.assign(el.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
};

function updateSketch(g) {
  const k = zoom * PT;
  g.span = spanOf(g);
  const { from, to, box } = g.span;
  const [el] = g.ghosts;
  const width = Math.max(1, (+$("drawWidth").value || 1) * k);
  setBox(el, box);
  if (mode === "rect") el.style.border = `${width}px solid ${$("drawColor").value}`;
  else if (mode === "highlight") { el.style.background = $("drawColor").value; el.style.mixBlendMode = "multiply"; }
  else if (mode === "cover") {
    el.style.background = $("coverColor").value === "auto" ? "#8887" : $("coverColor").value;
    el.style.outline = "1px dashed #1a62d6";
  } else {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) * k;
    el.style.cssText = `left:${from[0] * k}px;top:${from[1] * k - width / 2}px;width:${len}px;height:${width}px;background:${$("drawColor").value};transform-origin:0 50%;transform:rotate(${Math.atan2(to[1] - from[1], to[0] - from[0])}rad)`;
  }
}

function updateMarquee(g) {
  g.span = spanOf(g);
  setBox(g.ghosts[0], g.span.box);
}

function updateDrag(g) {
  const { p, now, at } = g;
  const [x0, y0, x1, y1] = g.bbox;
  const lone = g.items.length === 1 || g.items.slice(1).every((m) => m.type === "highlight") ? g.items[0] : null;
  const line = lone?.kind === "text" && lone.dir?.[0] > 0.99 ? lone.origin[1] - y0 : null; // taban çizgisi
  let dx = now[0] - at[0];
  let dy = now[1] - at[1];
  let box;
  const xs = (b) => [b[0], (b[0] + b[2]) / 2, b[2]].map((v) => ({ v }));
  const ys = (b) => [
    ...(line === null ? [] : [{ v: line + b[1], baseline: true }]),
    ...[b[1], (b[1] + b[3]) / 2, b[3]].map((v) => ({ v })),
  ];
  if (g.kind === "resize") {
    const w = x1 - x0;
    const h = y1 - y0;
    let f = Math.max(10 / Math.min(w, h), ((w + dx) * w + (h + dy) * h) / (w * w + h * h));
    if (g.snap) {
      const sx = snapAxis([{ v: x0 + w * f }], g.lines.x);
      const sy = snapAxis([{ v: y0 + h * f }], g.lines.y);
      if (sx !== null) f += sx / w;
      else if (sy !== null) f += sy / h;
    }
    box = [x0, y0, x0 + w * f, y0 + h * f];
  } else {
    // Sayfaya sığan öğe sayfanın dışına çıkmaz
    const clamp = (d, lo, hi, max) => (hi - lo >= max ? d : Math.min(Math.max(d, -lo), max - hi));
    dx = clamp(dx, x0, x1, p.width);
    dy = clamp(dy, y0, y1, p.height);
    const moved = () => [x0 + dx, y0 + dy, x1 + dx, y1 + dy];
    if (g.snap) {
      dx += snapAxis(xs(moved()), g.lines.x) ?? 0;
      dy += snapAxis(ys(moved()), g.lines.y) ?? 0;
    }
    box = moved();
  }
  g.box = box;
  g.delta = [box[0] - x0, box[1] - y0];

  const k = zoom * PT;
  const s = (box[2] - box[0]) / (x1 - x0);
  g.items.forEach((m, i) => {
    const [a, b, c, d] = m.bbox;
    const place = g.kind === "resize" ? box : [a + g.delta[0], b + g.delta[1], c + g.delta[0], d + g.delta[1]];
    setBox(g.ghosts[i], place);
    g.ghosts[i].style.backgroundSize = `${g.base.w * s}px ${g.base.h * s}px`;
    g.ghosts[i].style.backgroundPosition = `${-a * k * s}px ${-b * k * s}px`;
  });
  p.el.querySelectorAll(".guide").forEach((n) => n.remove());
  if (!g.snap) return;
  // Her yönde tek çizgi: listede önce gelen hiza (yazıda taban çizgisi, sonra kenar, orta) gösterilir
  const guide = (points, lines, lo, hi, css) => {
    for (const pt of points) {
      const hits = lines.filter((l) => !!pt.baseline === !!l.baseline && Math.abs(l.v - pt.v) <= 0.05);
      if (!hits.length) continue;
      const from = Math.min(lo, ...hits.map((l) => l.from));
      const to = Math.max(hi, ...hits.map((l) => l.to));
      const n = document.createElement("div");
      n.className = "guide";
      n.style.cssText = css(Math.round(pt.v * k) - 1, from * k, (to - from) * k);
      p.el.append(n);
      return;
    }
  };
  const right = g.kind === "resize";
  guide(right ? xs(box).slice(2) : xs(box), g.lines.x, box[1], box[3], (v, a, len) => `left:${v}px;top:${a}px;width:2px;height:${len}px`);
  guide(right ? ys(box).slice(2) : ys(box), g.lines.y, box[0], box[2], (v, a, len) => `top:${v}px;left:${a}px;height:2px;width:${len}px`);
}

const shift = (items, deltas) => {
  const list = (kind) => items.flatMap((m, i) => (m.kind === kind ? [{ id: m.id, dx: deltas[i][0], dy: deltas[i][1] }] : []));
  return { texts: list("text"), images: list("image"), shapes: list("shape") };
};
const moved = (items, deltas) => items.map((m, i) => ({ ...m, bbox: m.bbox.map((v, k) => v + deltas[i][k % 2]) }));

async function drop(g) {
  const { p, box, delta } = g;
  const i = pages.indexOf(p);
  if (g.kind === "draw") {
    const { from, to, box: b } = g.span;
    if (mode === "line" ? Math.hypot(b[2] - b[0], b[3] - b[1]) < 3 : b[2] - b[0] < 3 || b[3] - b[1] < 3) return;
    const cover = $("coverColor").value;
    apply(mode === "cover" ? await api.cover(i, b, cover === "auto" ? null : fromHex(cover))
      : await api.addShape(i, mode, from, to, { color: fromHex($("drawColor").value), width: Math.min(40, Math.max(0.25, +$("drawWidth").value || 1)) }));
    return draw(p);
  }
  if (g.kind === "marquee") {
    const found = g.all.filter((m) => inside(center(m.bbox), g.span.box) && !g.keep.some((s) => s.kind === m.kind && s.id === m.id)
      && (m.bbox[2] - m.bbox[0]) * (m.bbox[3] - m.bbox[1]) < p.width * p.height * 0.7);
    return select(p, [...g.keep, ...found]);
  }
  if (g.kind !== "resize" && Math.hypot(...delta) < 0.01) return;
  if (g.kind === "resize") {
    apply(await api.placeImage(i, g.items[0].id, box));
    return reselect(p, [{ ...g.items[0], bbox: box }]);
  }
  const keep = selected?.items.length > 0 || g.items[0].kind !== "text";
  await moveItems(p, g.items, g.items.map(() => delta), keep);
}

async function moveItems(p, items, deltas, keep = true) {
  apply(await api.moveItems(pages.indexOf(p), shift(items, deltas)));
  if (keep) await reselect(p, moved(items, deltas));
  else await draw(p);
}

function endDrag(g) {
  g.ghosts?.forEach((n) => n.remove());
  g.p.el.querySelectorAll(".guide").forEach((n) => n.remove());
  document.body.classList.remove("dragging");
  if (gesture === g) gesture = null;
  if (selected) $("selbar").hidden = false;
}

function select(p, items) {
  deselect();
  if (!items.length) return;
  selected = { p, items: items.map((m) => {
    const el = document.createElement("div");
    el.className = "sel";
    p.el.append(el);
    return { ...m, el };
  }) };
  const one = items.length === 1 ? items[0] : null;
  if (one?.kind === "image") selected.items[0].el.innerHTML = '<div class="handle"></div>';
  $("imgReplace").hidden = one?.kind !== "image";
  $("arrange").hidden = !!one;
  $("selCount").hidden = !!one;
  $("selCount").textContent = t("sel.count", { n: items.length });
  $("selPrice").hidden = !items.some((m) => m.kind === "text" && /\d/.test(m.text));
  $("selbar").hidden = false;
  placeSelection();
}

function placeSelection() {
  for (const m of selected?.items ?? []) setBox(m.el, m.bbox);
}

function deselect() {
  for (const m of selected?.items ?? []) m.el.remove();
  selected = null;
  $("selbar").hidden = true;
}

/** Değişiklikten sonra aynı öğeleri yeni yerlerinde yeniden seçer (sıraları değişmiş olabilir). */
async function reselect(p, wanted) {
  const all = tagged(await api.items(pages.indexOf(p)));
  const found = [];
  for (const w of wanted) {
    const off = (m) => m.bbox.reduce((n, v, i) => n + Math.abs(v - w.bbox[i]), 0);
    const best = all.filter((m) => m.kind === w.kind && !found.includes(m)).reduce((a, b) => (a && off(a) <= off(b) ? a : b), null);
    if (best) found.push(best);
  }
  select(p, found);
  await draw(p);
}

/** Ok tuşları: kutular hemen kayar, belge kısa bir duraklamadan sonra tek adımda değişir. */
function nudgeBy(dx, dy) {
  nudge ??= { dx: 0, dy: 0 };
  nudge.dx += dx;
  nudge.dy += dy;
  clearTimeout(nudge.timer);
  nudge.timer = setTimeout(guard(flushNudge), 500);
  for (const m of selected.items) setBox(m.el, m.bbox.map((v, k) => v + (k % 2 ? nudge.dy : nudge.dx)));
}

async function flushNudge() {
  if (!nudge) return;
  const { dx, dy, timer } = nudge;
  clearTimeout(timer);
  nudge = null;
  if (selected) await moveItems(selected.p, selected.items, selected.items.map(() => [dx, dy]));
}

const arrange = guard(async (how) => {
  await commit();
  if (!selected) return;
  const { p, items } = selected;
  // Yazının yüksekliği yazı tipine göre değişir; aynı boydaki yazılar taban çizgisinden hizalansın
  const boxes = items.map((m) => (m.kind === "text" && m.dir[0] > 0.99
    ? { bbox: [m.bbox[0], m.origin[1] - m.size * 0.72, m.bbox[2], m.origin[1] + m.size * 0.2] } : m));
  const [x0, y0, x1, y1] = union(boxes);
  await moveItems(p, items, boxes.map(({ bbox: [a, b, c, d] }) => ({
    left: [x0 - a, 0], center: [(x0 + x1 - a - c) / 2, 0], right: [x1 - c, 0],
    top: [0, y0 - b], middle: [0, (y0 + y1 - b - d) / 2], bottom: [0, y1 - d],
  })[how]));
});

const removeSelected = guard(async () => {
  await commit();
  if (!selected) return;
  const ids = (kind) => selected.items.filter((m) => m.kind === kind).map((m) => m.id);
  apply(await api.deleteItems(pages.indexOf(selected.p), { texts: ids("text"), images: ids("image"), shapes: ids("shape") }));
});

/** JPEG içindeki çevirme bilgisi (telefon fotoğrafları); PDF bunu dikkate almaz. */
function isTurned(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 2; i + 4 < v.byteLength && v.getUint8(i) === 0xff;) {
    const len = v.getUint16(i + 2);
    if (v.getUint8(i + 1) === 0xe1 && v.getUint32(i + 4) === 0x45786966) {
      const t = i + 10;
      const le = v.getUint16(t) === 0x4949;
      const dir = t + v.getUint32(t + 4, le);
      for (let n = 0; n < v.getUint16(dir, le); n++) {
        const at = dir + 2 + n * 12;
        if (v.getUint16(at, le) === 0x0112) return v.getUint16(at + 8, le) > 1;
      }
    }
    i += 2 + len;
  }
  return false;
}

/** PNG ve düz JPEG aynen kullanılır; diğer biçimler (WebP, GIF, BMP…) PNG'ye çevrilir. */
async function readImage(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50;
  let turned = false;
  try { turned = jpeg && isTurned(bytes); } catch { turned = true; }
  if (png || (jpeg && !turned)) return bytes;
  const bmp = await createImageBitmap(file).catch(() => { throw new Error(t("err.imageType")); });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext("2d").drawImage(bmp, 0, 0);
  const blob = await c.convertToBlob(jpeg ? { type: "image/jpeg", quality: 0.95 } : { type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
}

/** Ekranda en çok yer kaplayan sayfanın sırası */
function currentPage() {
  const v = view.getBoundingClientRect();
  const seen = pages.map((p) => {
    const r = p.el.getBoundingClientRect();
    return Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top);
  });
  return Math.max(0, seen.indexOf(Math.max(...seen)));
}

/** Resmi verilen noktaya, nokta yoksa sayfanın görünen bölümünün ortasına ekler ve seçer. */
async function insertImage(file, p = pages[currentPage()], at = null) {
  const bytes = await readImage(file);
  await showAdded(p, await api.addImage(pages.indexOf(p), bytes, at ?? visibleCenter(p), [p.width * 0.6, p.height * 0.6]));
}

/** Sayfanın ekranda görünen bölümünün ortası */
function visibleCenter(p) {
  const r = p.el.getBoundingClientRect();
  const v = view.getBoundingClientRect();
  return [p.width / 2, ((Math.max(r.top, v.top) + Math.min(r.bottom, v.bottom)) / 2 - r.top) / (zoom * PT)];
}

/** Eklenen resmi gösterir ve taşınabilsin diye seçer. */
async function showAdded(p, s) {
  setMode("edit");
  apply(s);
  await reselect(p, [{ kind: "image", bbox: s.result }]);
}

let imageGoal = null; // dosya seçilince: "add" | "replace"
const pickImage = (goal) => { imageGoal = goal; $("imgFile").value = ""; $("imgFile").click(); };
$("imgReplace").onclick = () => pickImage("replace");
$("imgFile").onchange = guard(async () => {
  const file = $("imgFile").files[0];
  if (!file) return;
  await commit();
  if (imageGoal === "add") return insertImage(file);
  if (selected?.items[0].kind !== "image") return;
  const { p, items: [image] } = selected;
  apply(await api.replaceImage(pages.indexOf(p), image.id, await readImage(file)));
  await reselect(p, [image]);
});
$("selDelete").onclick = removeSelected;
$("selClose").onclick = guard(async () => { await commit(); deselect(); });
for (const b of document.querySelectorAll("[data-arrange]")) b.onclick = () => arrange(b.dataset.arrange);

/** Açık kutudaki yazının satırını ekler/siler; kutuda bekleyen değişiklik önce uygulanır. */
const tableRow = (action) => guard(async () => {
  const { p, s } = active;
  const i = pages.indexOf(p);
  const [cx, cy] = center(s.bbox);
  if (!(await commit())) return;
  const off = (m) => Math.hypot(center(m.bbox)[0] - cx, center(m.bbox)[1] - cy);
  const { texts } = await api.items(i);
  if (!texts.length) return;
  apply(await api.tableRow(i, texts.reduce((a, b) => (off(b) < off(a) ? b : a)).id, action));
  toast(t(action === "insert" ? "row.added" : "row.deleted"));
});
$("rowAdd").onclick = tableRow("insert");
$("rowDel").onclick = tableRow("delete");
$("unmark").onclick = guard(async () => {
  const { p, mark } = active;
  closeField();
  apply(await api.deleteItems(pages.indexOf(p), { shapes: [mark.id] }));
});

function startAdd(p, x, y) {
  const size = 11;
  const s = { text: "", bbox: [x, y - size * 0.75, x, y + size * 0.25], size, color: [0, 0, 0], font: "Calibri", bold: false, align: "left" };
  openField(p, s, (text, opts) => text.trim() ? api.addText(pages.indexOf(p), x, y, text, opts) : null);
}

// Kutunun dışına tıklamak değişikliği uygular (sayfa tıklamalarını press yönetir).
document.addEventListener("mousedown", (e) => {
  if (active && e.target !== active.field && !$("bar").contains(e.target) && !e.target.closest("header, .page, .panel, dialog, #side")) commit();
}, true);

const act = (fn) => guard(async () => { if (await commit()) await fn(); });
/** Şifre gerekiyorsa sorup yeniden dener. call(password, file) */
async function withPassword(call) {
  let r = await call(null, null);
  while (r?.needPassword) {
    const password = await askPassword(r);
    if (password === null) return null;
    r = await call(password, r.needPassword);
  }
  return r;
}
const open = (file) => act(async () => show(await withPassword((password, same) => api.open(same ?? file, password))))();
const save = act(async () => {
  if ($("save").disabled || !(await reviewChanges())) return;
  const s = await api.save();
  if (s) { setState(s); toast(t("saved")); }
});
const saveAs = act(async () => {
  if ($("saveAs").disabled || !(await reviewChanges())) return;
  const s = await api.saveAs();
  if (s) { setState(s); toast(t("savedAs", { name: s.name })); }
});
const undo = act(async () => { if (!$("undo").disabled) apply(await api.undo()); });
const redo = act(async () => { if (!$("redo").disabled) apply(await api.redo()); });
const setZoom = act(() => {
  const mid = (view.scrollTop + view.clientHeight / 2) / view.scrollHeight;
  layout();
  view.scrollTop = mid * view.scrollHeight - view.clientHeight / 2;
});
const zoomBy = (f) => { zoom = Math.min(4, Math.max(0.25, Math.round(zoom * f * 100) / 100)); setZoom(); };

$("open").onclick = $("open2").onclick = () => open();
$("save").onclick = save;
$("saveAs").onclick = saveAs;
$("undo").onclick = undo;
$("redo").onclick = redo;
for (const b of document.querySelectorAll("[data-mode]")) b.onclick = act(() => setMode(mode !== b.dataset.mode ? b.dataset.mode : mode === "edit" ? null : "edit"));
$("drawClose").onclick = () => setMode("edit");
$("drawColor").oninput = () => { colors[mode] = $("drawColor").value; };
$("addImage").onclick = act(() => pickImage("add"));
$("zoomIn").onclick = () => zoomBy(1.2);
$("zoomOut").onclick = () => zoomBy(1 / 1.2);
$("ok").onclick = commit;
$("cancel").onclick = closeField;
$("del").onclick = () => { active.field.value = ""; commit(); };
$("bold").onclick = () => {
  $("bold").setAttribute("aria-pressed", $("bold").getAttribute("aria-pressed") !== "true");
  active.place();
};
for (const id of ["size", "color", "align"]) $(id).oninput = () => active?.place();

document.addEventListener("keydown", (e) => {
  if (gesture) { // sürüklerken yalnızca Esc çalışır
    if (e.key === "Escape" && !gesture.up) endDrag(gesture);
    if (e.key === "Alt") e.preventDefault();
    return;
  }
  if (active && e.key === "Escape") return closeField();
  if (document.querySelector("dialog[open]")) return;
  const typing = e.target !== active?.field && e.target.matches("input:not([type=checkbox]), select");
  if (e.key === "Escape") {
    if (DRAW.includes(mode) || mode === "add") return setMode("edit");
    if (selected) return $("selClose").onclick();
    if (!$("findbar").hidden) return closeFind();
  }
  if (selected && !active && !typing) {
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); return removeSelected(); }
    const step = e.shiftKey ? 10 : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (by) { e.preventDefault(); return nudgeBy(...by); }
  }
  if (active?.form && e.key === "Tab") { e.preventDefault(); return nextFormField(e.shiftKey); }
  if (active && e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); return commit(); }
  if (!(MAC ? e.metaKey : e.ctrlKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  if ((active || typing) && ["z", "y", "a"].includes(key)) return; // kutu içinde olağan geri alma
  const run = {
    o: () => open(), s: () => (e.shiftKey ? saveAs() : save()), z: () => (e.shiftKey ? redo() : undo()), y: redo,
    f: () => openFind(), p: () => print(), a: selectAll,
    "+": () => zoomBy(1.2), "=": () => zoomBy(1.2), "-": () => zoomBy(1 / 1.2),
    0: () => { zoom = 1; setZoom(); },
  }[key];
  if (run) { e.preventDefault(); run(); }
});
view.addEventListener("wheel", (e) => {
  if (!e.ctrlKey && !e.metaKey) return; // dokunmatik yüzeyde iki parmakla yakınlaştırma da ctrlKey gelir
  e.preventDefault();
  zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
}, { passive: false });

const selectAll = act(async () => {
  if (!pages.length) return;
  if (mode !== "edit") setMode("edit");
  const p = pages[currentPage()];
  const all = tagged(await api.items(pages.indexOf(p)));
  select(p, all.filter((m) => (m.bbox[2] - m.bbox[0]) * (m.bbox[3] - m.bbox[1]) < p.width * p.height * 0.7));
});

document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (!f || document.querySelector("dialog[open]")) return;
  if (!f.type.startsWith("image/")) return open(bridge.pathOf(f));
  if (!pages.length) return pdfFromImages([...e.dataTransfer.files]);
  const p = pages.find((x) => x.el.contains(e.target));
  if (p) act(() => insertImage(f, p, pointOn(p, e)))();
});
document.addEventListener("paste", (e) => {
  const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
  if (f && pages.length && !active && !document.querySelector("dialog[open]")) act(() => insertImage(f))();
});
bridge.onOpenFile((file) => { if (!document.querySelector("dialog[open]")) open(file); });
