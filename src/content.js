// Sayfa içerik akışındaki resimleri bulur ve çizim sırasını bozmadan yerinde düzenler.
import * as mupdf from "../mupdf/mupdf.js";
import { UserError } from "./errors.js";

const { concat, invert, identity } = mupdf.Matrix;
const PAINT = new Set(["f", "F", "f*", "B", "B*", "b", "b*", "S", "s", "sh", "Do", "Tj", "TJ", "'", '"', "BI"]);
const PATH_END = new Set(["f", "F", "f*", "B", "B*", "b", "b*", "S", "s", "n"]);
const WS = /[\0\t\n\f\r ]/;
const DELIM = /[\0\t\n\f\r ()<>[\]{}/%]/;
const MAX_DEPTH = 8;
const INK = "PEdInk"; // imza ve kaşenin mürekkep gibi görünmesini sağlayan ayarın adı

export const fmt = (m) => m.map((n) => (Math.abs(n) < 1e-9 ? "0" : String(+n.toFixed(6)))).join(" ");
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const bounds = (pts) => [
  Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])),
  Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1])),
];
export const mapRect = (m, [x0, y0, x1, y1]) =>
  bounds([apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)]);
const meet = (a, b) => !a ? b : !b ? a
  : [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
export const join = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const contains = (a, b, tol = 0.5) =>
  b[0] >= a[0] - tol && b[1] >= a[1] - tol && b[2] <= a[2] + tol && b[3] <= a[3] + tol;

/** İçerik akışını {op, args, start, end} listesine ayırır. */
export function parseOps(t) {
  const ops = [];
  let args = [];
  let start = -1;
  let i = 0;
  const string = () => {
    let depth = 0;
    do {
      if (t[i] === "\\") i++;
      else if (t[i] === "(") depth++;
      else if (t[i] === ")") depth--;
      i++;
    } while (depth && i < t.length);
  };
  while (i < t.length) {
    const c = t[i];
    if (WS.test(c)) { i++; continue; }
    if (c === "%") { while (i < t.length && t[i] !== "\n" && t[i] !== "\r") i++; continue; }
    const at = i;
    if (start < 0) start = at;
    if (c === "(") { string(); args.push(t.slice(at, i)); continue; }
    if (c === "<" && t[i + 1] !== "<") { i = t.indexOf(">", i) + 1 || t.length; args.push(t.slice(at, i)); continue; }
    if (c === "<" || (c === ">" && t[i + 1] === ">")) { i += 2; args.push(t.slice(at, i)); continue; }
    if ("[]{}>)".includes(c)) { i++; args.push(c); continue; }
    i++;
    while (i < t.length && !DELIM.test(t[i])) i++;
    const word = t.slice(at, i);
    if (c === "/" || /^[+\-.\d]/.test(word) || word === "true" || word === "false" || word === "null") {
      args.push(word);
      continue;
    }
    if (word === "BI") {
      const id = /[\s>\]]ID[\0\t\n\f\r ]/g;
      id.lastIndex = i;
      if (!id.exec(t)) throw new UserError("err.inlineImage");
      const ei = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
      ei.lastIndex = id.lastIndex - 1;
      let m;
      // Resim verisinin içinde rastlantıyla geçen "EI" atlanır: ardından düz metin gelmeli
      while ((m = ei.exec(t)) && /[^\t\n\f\r\x20-\x7e]/.test(t.slice(ei.lastIndex, ei.lastIndex + 12)));
      if (!m) throw new UserError("err.inlineImage");
      i = ei.lastIndex;
    }
    ops.push({ op: word, args, start, end: i });
    args = [];
    start = -1;
  }
  return ops;
}

const decodeName = (n) => n.slice(1).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
const rectOf = (obj) => {
  const v = [0, 1, 2, 3].map((i) => obj.get(i).asNumber());
  return [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])];
};
const readText = (obj) => Buffer.from(obj.readStream().asUint8Array()).toString("latin1");

function scan(ctx, images, depth) {
  const ops = parseOps(ctx.text);
  let state = { ctm: ctx.base, clip: ctx.clip, ink: null };
  const stack = [];
  let path = null;
  let clipping = false;
  ctx.paints = 0;
  ctx.fills = [];
  const xobjects = ctx.resources?.get("XObject");
  const add = (x, y) => {
    const p = apply(state.ctm, x, y);
    path = path ? join(path, [...p, ...p]) : [...p, ...p];
  };
  for (const o of ops) {
    const n = o.args.map(Number);
    switch (o.op) {
      case "q": stack.push({ start: o.start, bodyStart: o.end, end: null, paints: 0, ...state }); break;
      case "Q": {
        const b = stack.pop();
        if (b) { b.end = o.end; state = { ctm: b.ctm, clip: b.clip, ink: b.ink }; }
        break;
      }
      case "cm": if (n.length === 6 && n.every(Number.isFinite)) state = { ...state, ctm: concat(n, state.ctm) }; break;
      case "re": add(n[0], n[1]); add(n[0] + n[2], n[1]); add(n[0], n[1] + n[3]); add(n[0] + n[2], n[1] + n[3]); break;
      case "m": case "l": case "c": case "v": case "y":
        for (let i = 0; i + 1 < n.length; i += 2) add(n[i], n[i + 1]);
        break;
      case "W": case "W*": clipping = true; break;
      case "gs": state = { ...state, ink: o.args[0]?.startsWith(`/${INK}`) ? { start: o.start, end: o.end } : null }; break;
    }
    const filled = "fF".includes(o.op[0]) || "bB".includes(o.op[0]) ? path : null;
    if (PATH_END.has(o.op)) {
      if (clipping && path) state = { ...state, clip: meet(state.clip, path) };
      path = null;
      clipping = false;
    }
    if (!PAINT.has(o.op)) continue;
    ctx.paints++;
    for (const b of stack) b.paints++;
    const target = { ctx, start: o.start, end: o.end, ctm: state.ctm, clip: state.clip, ink: state.ink, blocks: [...stack] };
    if (filled) ctx.fills.push({ ...target, box: meet(filled, state.clip) });
    if (o.op === "BI") images.push(target);
    if (o.op !== "Do" || !xobjects?.isDictionary()) continue;
    const x = xobjects.get(decodeName(o.args[0] ?? "/"));
    if (!x.isStream()) continue;
    const type = x.get("Subtype").asName();
    if (type === "Image") images.push({ ...target, xobj: x });
    if (type === "Form" && depth < MAX_DEPTH) {
      const mtx = x.get("Matrix");
      const base = concat(mtx.isArray() ? [0, 1, 2, 3, 4, 5].map((i) => mtx.get(i).asNumber()) : identity, state.ctm);
      const box = x.get("BBox");
      const res = x.get("Resources");
      scan({
        text: readText(x), resources: res.isDictionary() ? res : ctx.resources, form: x, parent: target,
        base, clip: box.isArray() ? meet(state.clip, mapRect(base, rectOf(box))) : state.clip,
      }, images, depth + 1);
    }
  }
}

/** Sayfanın birleştirilmiş içerik akışı (latin1). */
export function pageStream(page) {
  const c = page.getObject().get("Contents");
  const parts = [];
  if (c.isArray()) c.forEach((s) => { if (s.isStream()) parts.push(readText(s)); });
  else if (c.isStream()) parts.push(readText(c));
  return parts.join("\n");
}

/** Sayfadaki resimler; bbox görünen (kırpılmış) alanın ekran koordinatıdır. */
export function findImages(page) {
  const obj = page.getObject();
  const res = obj.getInheritable("Resources");
  const root = { text: pageStream(page), resources: res.isDictionary() ? res : null, base: identity, clip: null, page: obj };
  const images = [];
  scan(root, images, 0);
  const view = page.getTransform();
  return images.map((target) => {
    const full = mapRect(target.ctm, [0, 0, 1, 1]);
    const visible = meet(full, target.clip);
    return { target, full, visible, bbox: mapRect(view, visible) };
  }).filter(({ visible: v, bbox: b }) => v[2] > v[0] && v[3] > v[1] && b[2] - b[0] > 2 && b[3] - b[1] > 2)
    .map((im, id) => ({ ...im, id }));
}

const splice = (t, a, b, s) => t.slice(0, a) + s + t.slice(b);

function resourceDict(doc, ctx, group) {
  if (!ctx.resources) (ctx.page ?? ctx.form).put("Resources", (ctx.resources = doc.newDictionary()));
  let x = ctx.resources.get(group);
  if (!x.isDictionary()) ctx.resources.put(group, (x = doc.newDictionary()));
  return x;
}
const xobjectDict = (doc, ctx) => resourceDict(doc, ctx, "XObject");

/** Mürekkep görünümü: beyaz yerler altını kapatmaz, renkler üst üste biner. */
function inkOp(doc, ctx) {
  resourceDict(doc, ctx, "ExtGState").put(INK, { Type: doc.newName("ExtGState"), BM: doc.newName("Multiply") });
  return `/${INK} gs`;
}

/** Değişen akışı yazar. Formlar başka yerde de kullanılabileceği için kopyalanır. */
function writeBack(doc, ctx, text, grow) {
  if (!ctx.parent) {
    ctx.page.put("Contents", doc.addStream(Buffer.from(text, "latin1"), {}));
    return;
  }
  const dict = doc.newDictionary();
  ctx.form.forEach((v, k) => { if (!["Length", "Filter", "DecodeParms"].includes(k)) dict.put(k, v); });
  if (grow && ctx.form.get("BBox").isArray()) {
    const box = join(rectOf(ctx.form.get("BBox")), mapRect(invert(ctx.base), grow));
    const arr = doc.newArray();
    box.forEach((v) => arr.push(v));
    dict.put("BBox", arr);
  }
  const ref = doc.addStream(Buffer.from(text, "latin1"), dict);
  const name = `PEdX${ref.asIndirect()}`;
  const p = ctx.parent;
  xobjectDict(doc, p.ctx).put(name, ref);
  writeBack(doc, p.ctx, splice(p.ctx.text, p.start, p.end, `/${name} Do`), grow);
}

const solid = (m) => {
  if (Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-9) throw new UserError("err.imageMove");
  return m;
};

/** Resmi ekran koordinatındaki matrise göre taşır veya boyutlandırır. */
export function transformImage(doc, page, image, viewMatrix) {
  const view = page.getTransform();
  const move = concat(concat(view, viewMatrix), invert(view));
  const after = mapRect(move, image.visible);
  let t = image.target;
  // Form yalnızca bu resmi çiziyorsa formun kendisi taşınır
  while (t.ctx.parent && t.ctx.paints === 1) t = t.ctx.parent;
  const { ctx } = t;
  // Yalnızca bu resme ait q…Q bloğu (kırpması dahil) birlikte taşınır
  const own = t.blocks.find((b) => b.paints === 1 && b.end !== null);
  const at = own ?? t;
  const ctm = solid(at.ctm);
  const pageBox = mapRect(invert(view), page.getBounds());
  const outer = own ? t.blocks.slice(0, t.blocks.indexOf(own)) : t.blocks;
  const clipped = at.clip && !contains(at.clip, meet(after, pageBox));
  const body = ctx.text.slice(at.start, at.end);
  if (clipped && outer[0]?.end) {
    // Ortak bir kırpma alanının dışına çıkıyor: o bloğun hemen ardına alınır
    const local = concat(concat(ctm, move), invert(solid(outer[0].ctm)));
    let text = splice(ctx.text, outer[0].end, outer[0].end, `\nq ${fmt(local)} cm ${body} Q\n`);
    text = splice(text, at.start, at.end, " ");
    return writeBack(doc, ctx, text, after);
  }
  const local = concat(concat(ctm, move), invert(ctm));
  writeBack(doc, ctx, splice(ctx.text, at.start, at.end, `q ${fmt(local)} cm ${body} Q`), after);
}

export function loadImage(bytes) {
  try {
    return new mupdf.Image(bytes);
  } catch {
    throw new UserError("err.imageRead");
  }
}

/** Resmin mürekkep görünümünü açar veya kapatır. */
export function setInk(doc, page, { target: { ctx, start, end, ink } }, on) {
  if (!!ink === on) return;
  writeBack(doc, ctx, on ? splice(ctx.text, start, end, `q ${inkOp(doc, ctx)} ${ctx.text.slice(start, end)} Q`) : splice(ctx.text, ink.start, ink.end, " "));
}

/** Resmi her şeyin önüne veya arkasına alır. Taranmış sayfada ve dolu zeminde "arka", zeminin hemen üstüdür. */
export function orderImage(doc, page, image, front) {
  let t = image.target;
  while (t.ctx.parent && t.ctx.paints === 1) t = t.ctx.parent;
  const { ctx } = t;
  const own = t.blocks.find((b) => b.paints === 1 && b.end !== null) ?? t;
  const sheet = mapRect(invert(page.getTransform()), page.getBounds());
  const area = (b) => (b ? Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]) : 0);
  let at = { pos: ctx.text.length, ctm: ctx.base };
  if (front) {
    // Kapanmamış ayarlar öndeki resmi etkilemesin
    ctx.text = `q\n${ctx.text}\nQ\n`;
    own.start += 2; own.end += 2;
    at.pos = ctx.text.length;
  } else {
    const grounds = [...findImages(page).filter((m) => m.id !== image.id).map((m) => ({ ...m.target, box: m.visible })), ...ctx.fills]
      .map((g) => { while (g.ctx.parent && g.ctx.text !== ctx.text) g = { ...g.ctx.parent, box: g.box }; return g; })
      .filter((g) => g.ctx.text === ctx.text && g.start !== t.start && area(meet(g.box, sheet)) > area(sheet) * 0.7);
    const ground = grounds.reduce((a, b) => (a && a.end >= b.end ? a : b), null);
    const block = ground?.blocks.find((b) => b.paints === 1 && b.end !== null) ?? ground;
    at = ground ? { pos: block.end, ctm: block.ctm } : { pos: 0, ctm: ctx.base };
  }
  const clip = own.clip && !contains(own.clip, image.full) ? own.clip : null;
  const cut = clip ? `${fmt([clip[0], clip[1], clip[2] - clip[0], clip[3] - clip[1]])} re W n ` : "";
  // Kırpma sayfa koordinatında, resim kendi matrisiyle çizilir
  const body = `\nq ${fmt(invert(solid(at.ctm)))} cm ${cut}${fmt(solid(own.ctm))} cm ${ctx.text.slice(own.start, own.end)} Q\n`;
  const text = at.pos >= own.end
    ? splice(splice(ctx.text, at.pos, at.pos, body), own.start, own.end, " ")
    : splice(splice(ctx.text, own.start, own.end, " "), at.pos, at.pos, body);
  writeBack(doc, ctx, text);
}

/** Sayfaya yeni resim ekler; max: en çok kaplayacağı [en, boy], center: ortası, ink: mürekkep görünümü. Eklenen kutuyu döndürür. */
export function placeNewImage(doc, page, bytes, center, max, ink = false) {
  const img = loadImage(bytes);
  // 96 dpi doğal boyut, sığmıyorsa küçültülür
  const scale = Math.min(0.75, max[0] / img.getWidth(), max[1] / img.getHeight());
  const w = img.getWidth() * scale;
  const h = img.getHeight() * scale;
  const [, , W, H] = page.getBounds();
  const x = Math.min(Math.max(center[0] - w / 2, 0), W - w);
  const y = Math.min(Math.max(center[1] - h / 2, 0), H - h);
  const obj = page.getObject();
  const res = obj.getInheritable("Resources");
  const ctx = { text: pageStream(page), resources: res.isDictionary() ? res : null, page: obj };
  const ref = doc.addImage(img);
  const name = `PEdI${ref.asIndirect()}`;
  xobjectDict(doc, ctx).put(name, ref);
  const m = concat([w, 0, 0, -h, x, y + h], invert(page.getTransform()));
  writeBack(doc, ctx, `q\n${ctx.text}\nQ q ${fmt(m)} cm ${ink ? `${inkOp(doc, ctx)} ` : ""}/${name} Do Q\n`);
  return [x, y, x + w, y + h];
}

/** Yeni resmi eskisinin görünen alanına, oranını bozmadan ve ortalayarak yerleştirir. */
export function replaceImage(doc, page, image, bytes) {
  const img = loadImage(bytes);
  const ratio = img.getWidth() / img.getHeight();
  const { ctx, start, end, ctm } = image.target;
  const view = page.getTransform();
  const seen = concat(solid(ctm), view);
  const straight = (Math.abs(seen[1]) + Math.abs(seen[2]) < 0.01) || (Math.abs(seen[0]) + Math.abs(seen[3]) < 0.01);
  let target;
  if (straight) {
    const [x0, y0, x1, y1] = image.bbox;
    const w = Math.min(x1 - x0, (y1 - y0) * ratio);
    const h = w / ratio;
    target = concat([w, 0, 0, -h, (x0 + x1 - w) / 2, (y0 + y1 + h) / 2], invert(view));
  } else {
    const box = Math.hypot(ctm[0], ctm[1]) / Math.hypot(ctm[2], ctm[3]);
    const sx = Math.min(1, ratio / box);
    const sy = Math.min(1, box / ratio);
    target = concat([sx, 0, 0, sy, (1 - sx) / 2, (1 - sy) / 2], ctm);
  }
  const ref = doc.addImage(img);
  const name = `PEdI${ref.asIndirect()}`;
  xobjectDict(doc, ctx).put(name, ref);
  writeBack(doc, ctx, splice(ctx.text, start, end, `q ${fmt(concat(target, invert(ctm)))} cm /${name} Do Q`));
}

export function deleteImage(doc, _page, { target: { ctx, start, end } }) {
  writeBack(doc, ctx, splice(ctx.text, start, end, " "));
}
