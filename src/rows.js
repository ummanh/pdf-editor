// Tabloya satır ekleme/silme. PDF'te tablo yoktur: satırın çizgileri ve zemini sayfa çiziminden bulunur,
// altındaki her şey bir satır boyu kaydırılır, sınırı aşan uzun çizgi ve zeminler uzatılır/kısaltılır.
import * as mupdf from "../mupdf/mupdf.js";
import { UserError } from "./errors.js";
import { apply, bounds, fmt, join, pageStream, parseOps } from "./content.js";

const { concat, invert, identity } = mupdf.Matrix;
const PAINT = new Set(["f", "F", "f*", "B", "B*", "b", "b*", "S", "s", "n"]);
const LINE_STYLE = new Set(["w", "J", "j", "d", "M"]);
const EPS = 2;

/** Sayfadaki çizimler: her biri alt yollarına ayrılmış {start, end, subs, paint, clip, ctm, style}. */
function readPaths(text, view) {
  const groups = [];
  let state = { ctm: identity, fill: "", stroke: "", line: {}, gs: "" };
  const stack = [];
  let cur = null;
  for (const o of parseOps(text)) {
    const n = o.args.map(Number);
    const src = () => text.slice(o.start, o.end);
    if (["m", "l", "c", "v", "y", "h", "re"].includes(o.op)) {
      cur ??= { start: o.start, subs: [], clip: "" };
      if (o.op === "m" || o.op === "re" || !cur.subs.length) cur.subs.push([]);
      const pts = o.op === "re" ? [[n[0], n[1]], [n[0] + n[2], n[1] + n[3]]]
        : Array.from({ length: n.length >> 1 }, (_, i) => [n[2 * i], n[2 * i + 1]]);
      cur.subs.at(-1).push({ op: o.op, pts });
      continue;
    }
    if (o.op === "W" || o.op === "W*") { if (cur) cur.clip = o.op; continue; }
    if (PAINT.has(o.op)) {
      if (cur) {
        const m = concat(state.ctm, view);
        const subs = cur.subs.map((ops) => {
          const pts = ops.flatMap((k) => k.pts).map((p) => apply(m, ...p));
          return pts.length ? { ops, box: bounds(pts) } : null;
        }).filter(Boolean);
        groups.push({
          ...cur, subs, end: o.end, paint: o.op, ctm: state.ctm, m,
          style: [state.gs, state.fill, state.stroke, ...Object.values(state.line)].filter(Boolean).join(" "),
        });
      }
      cur = null;
      continue;
    }
    cur = null;
    if (o.op === "q") stack.push(state);
    else if (o.op === "Q") state = stack.pop() ?? state;
    else if (o.op === "cm" && n.length === 6) state = { ...state, ctm: concat(n, state.ctm) };
    else if (o.op === "gs") state = { ...state, gs: src() };
    else if (["g", "rg", "k", "cs"].includes(o.op)) state = { ...state, fill: src() };
    else if (["G", "RG", "K", "CS"].includes(o.op)) state = { ...state, stroke: src() };
    else if (o.op === "sc" || o.op === "scn") state = { ...state, fill: `${/\bcs$|\bcs /.exec(state.fill) ? state.fill.split(" cs")[0] + " cs " : ""}${src()}` };
    else if (o.op === "SC" || o.op === "SCN") state = { ...state, stroke: `${/\bCS$|\bCS /.exec(state.stroke) ? state.stroke.split(" CS")[0] + " CS " : ""}${src()}` };
    else if (LINE_STYLE.has(o.op)) state = { ...state, line: { ...state.line, [o.op]: src() } };
  }
  return groups;
}

const height = (b) => b[3] - b[1];
const midY = (b) => (b[1] + b[3]) / 2;
const midX = (b) => (b[0] + b[2]) / 2;
const thin = (g, s) => Math.min(height(s.box), s.box[2] - s.box[0]) < 3;
const touches = (a, b, pad = 0) => a[0] <= b[2] + pad && a[2] >= b[0] - pad && a[1] <= b[3] + pad && a[3] >= b[1] - pad;

/** Tıklanan yazının satırını ve ait olduğu tabloyu bulur. */
function findRow(groups, segs, seg, page) {
  const [, , W, H] = page;
  const drawn = groups.filter((g) => !g.clip && g.paint !== "n").flatMap((g) => g.subs.map((s) => ({ ...s, thin: thin(g, s) })))
    .filter((s) => !(s.box[2] - s.box[0] > W * 0.95 && height(s.box) > H * 0.95));
  const x = midX(seg.bbox);
  const y = midY(seg.bbox);
  const over = drawn.filter((s) => s.box[0] <= x && s.box[2] >= x && s.box[2] - s.box[0] > 10);
  const edges = (items) => {
    const ys = items.flatMap((s) => (s.thin ? [midY(s.box)] : [s.box[1], s.box[3]]));
    return [Math.max(...ys.filter((v) => v < y)), Math.min(...ys.filter((v) => v > y))];
  };
  const fits = ([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b - a > seg.size * 0.7 && b - a < 150;
  let band = edges(over.filter((s) => s.thin && height(s.box) < 3));
  if (!fits(band)) band = edges(over.filter((s) => height(s.box) < 150));
  if (fits(band)) {
    let table = [seg.bbox[0], band[0], seg.bbox[2], band[1]];
    for (let changed = true; changed;) {
      changed = false;
      for (const s of drawn) {
        if (!touches(s.box, table, EPS)) continue;
        const next = join(table, s.box);
        if (next.some((v, i) => Math.abs(v - table[i]) > 0.01)) { table = next; changed = true; }
      }
    }
    return { y0: band[0], y1: band[1], table };
  }
  // Çizgisiz liste: satır aralığı komşu yazılardan bulunur
  const same = segs.filter((s) => Math.abs(s.origin[1] - seg.origin[1]) < seg.size * 0.35);
  const lines = [...new Set(segs.filter((s) => s.bbox[0] < seg.bbox[2] && s.bbox[2] > seg.bbox[0]).map((s) => s.origin[1]))].sort((a, b) => a - b);
  const at = lines.indexOf(seg.origin[1]);
  const gaps = [lines[at + 1] - lines[at], lines[at] - lines[at - 1]].filter((g) => g > seg.size * 0.8 && g < seg.size * 4);
  if (!gaps.length) throw new UserError("err.noRow");
  const pitch = Math.min(...gaps);
  const y1 = seg.origin[1] + (pitch - seg.size * 0.7) / 2;
  let bottom = y1;
  for (let i = at + 1; i < lines.length && lines[i] - lines[i - 1] < pitch * 1.5; i++) bottom = lines[i] + (pitch - seg.size * 0.7) / 2;
  const box = same.map((s) => s.bbox).reduce(join);
  return { y0: y1 - pitch, y1, table: [box[0], y1 - pitch, box[2], bottom] };
}

/** Alt yolu ekran koordinatındaki f(x, y) ile yeniden yazar. */
function redraw(sub, m, f) {
  const back = invert(m);
  const move = ([x, y]) => apply(back, ...f(...apply(m, x, y)));
  const n = (v) => String(+v.toFixed(4));
  return sub.ops.map(({ op, pts }) => {
    const p = pts.map(move);
    if (op === "re") return `${n(p[0][0])} ${n(p[0][1])} ${n(p[1][0] - p[0][0])} ${n(p[1][1] - p[0][1])} re`;
    return `${p.flat().map(n).join(" ")} ${op}`.trim();
  }).join(" ");
}

/**
 * Satır planı: hangi yazı/resim/şeklin ne kadar kayacağı ve çizimin yeni hali (draw).
 * others: resim ve şekillerin kutuları.
 */
export function planRow(page, segs, seg, action, others) {
  if (Math.abs(seg.dir[0] - 1) > 0.01) throw new UserError("err.noRow");
  const view = page.getTransform();
  const bounds0 = page.getBounds();
  const pageH = bounds0[3];
  const groups = readPaths(pageStream(page), view);
  const { y0, y1, table } = findRow(groups, segs, seg, bounds0);
  const h = y1 - y0;
  const insert = action === "insert";
  const step = insert ? h : -h;
  const inTable = (b) => midX(b) >= table[0] - EPS && midX(b) <= table[2] + EPS;
  const inRow = (b) => midY(b) > y0 && midY(b) <= y1 && inTable(b);

  // Tablonun altındaki içerik yalnızca yeni satır üstüne binecekse, ilk yeterli boşluğa kadar kayar
  const all = [...segs.map((s) => s.bbox), ...others,
    ...groups.filter((g) => !g.clip && g.paint !== "n").flatMap((g) => g.subs.map((s) => s.box)).filter((b) => height(b) < pageH * 0.95)];
  let last = table[3];
  if (insert) {
    const under = all.filter((b) => b[1] > table[3] + 0.5 && b[2] > table[0] && b[0] < table[2]).sort((a, b) => a[1] - b[1]);
    for (const b of under) {
      if (b[1] - last >= h + 2) break; // yeterli boşluk var, gerisi yerinde kalır
      last = Math.max(last, b[3]);
    }
  }
  last += EPS;
  const moving = (b) => midY(b) > y1 && midY(b) <= last && (inTable(b) || b[1] > table[3]);
  if (insert) {
    const bottom = Math.max(table[3], ...all.filter(moving).map((b) => b[3]));
    if (bottom + h > pageH - 12) throw new UserError("err.pageFull");
  }

  return { step, inRow, moving, draw };

  /** Çizimin yeni akışı. Yazılar silindikten sonra çağrılır: kayan kırpma alanları eski yerindeki yazıyı gizlerdi. */
  function draw() {
    const text = pageStream(page);
    const above = [];
    const copies = [];
    let out = "";
    let pos = 0;
    for (const g of readPaths(text, view)) {
      let changed = false;
      const parts = [];
      for (const s of g.subs) {
        const b = s.box;
        const tall = height(b) > h * 1.6;
        let f = null;
        let drop = false;
        if (g.clip) {
          // Kırpma alanı tabloyla birlikte uzar; kısaltmaya gerek yok
          if (insert && b[3] > y1 - EPS && b[1] < y1 && touches(b, table)) f = (x, y) => [x, y > y1 - EPS ? y + h : y];
          else if (insert && b[1] >= y1 - EPS && moving(b)) f = (x, y) => [x, y + h];
          else if (!insert && !tall && moving(b)) f = (x, y) => [x, y - h];
        } else if (b[1] <= last && (inTable(b) || b[1] > table[3])) {
          if (tall && b[1] < y1 - EPS) {
            if (b[3] > (insert ? y1 : y0) + EPS) f = (x, y) => [x, y > y1 ? y + step : !insert && y > y0 ? y0 : y];
          } else if (midY(b) > y1 + EPS) f = (x, y) => [x, y + step];
          else if (!insert && midY(b) > y0 + EPS) drop = true;
        }
        changed ||= !!f || drop;
        if (!drop) parts.push(redraw(s, g.m, f ?? ((x, y) => [x, y])));
        if (!insert || g.clip || g.paint === "n" || !inTable(b)) continue;
        const wrap = (ff) => `q ${fmt(g.ctm)} cm ${g.style} ${redraw(s, g.m, ff)} ${g.paint} Q`;
        const line = thin(g, s);
        if (!tall && midY(b) > y0 + EPS && midY(b) <= y1 + EPS) {
          copies.push({ line, src: wrap((x, y) => [x, y + h]) });
          if (line && Math.abs(midY(b) - y1) <= EPS) above.push(wrap((x, y) => [x, y]));
        } else if (line && f && tall) above.push(wrap(f)); // uzayan dikey çizgiler yeni zeminin üstünde kalmalı
      }
      if (!changed) continue;
      out += text.slice(pos, g.start) + (parts.length ? `${parts.join(" ")} ${g.clip} ${g.paint}` : "n");
      pos = g.end;
    }
    out += text.slice(pos);
    if (copies.length) {
      const pick = (line) => copies.filter((c) => c.line === line).map((c) => c.src);
      out = `q\n${out}\nQ\n${[...pick(false), ...above, ...pick(true)].join("\n")}\n`;
    }
    return out;
  }
}
