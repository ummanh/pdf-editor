// Taranmış yazının görüntüsüne bakarak yazı tipini, kalınlığını, eğikliğini ve boyunu bulur:
// yazı her aday yazı tipiyle aynı genişlikte çizilir, görüntüye en çok benzeyen seçilir.
import * as mupdf from "../mupdf/mupdf.js";
import { findFonts, fontBytes } from "./fonts.js";

const SCALE = 4;
const FAMILIES = [["Arial", ""], ["Times New Roman", "Serif"], ["Calibri", "Calibri"]];
const STYLES = [["", {}], ["Bold", { bold: true }], ["Italic", { italic: true }], ["BoldItalic", { bold: true, italic: true }]];

let fonts = null;
function candidates() {
  if (fonts) return fonts;
  const seen = new Set();
  const list = FAMILIES.flatMap(([name, tag]) => STYLES.map(([suffix, style]) => {
    const found = findFonts(name, { bold: false, italic: false, ...style })[0];
    const bytes = found && fontBytes(found.file);
    // Kurulu olmayan yazı tipinin yerine benzeri gelir; aynı dosya iki kez denenmez. Telefonda yazı tipleri sonradan iner.
    if (!bytes || seen.has(`${found.file}|${found.subfont}`)) return null;
    seen.add(`${found.file}|${found.subfont}`);
    return { tag: tag + (suffix && `-${suffix}`), font: new mupdf.Font(found.psName, bytes, found.subfont) };
  })).filter(Boolean);
  if (list.length) fonts = list;
  return list;
}

/** Yazıyı kutunun içine gri tonlamalı çizer: mürekkep 1'e, kâğıt 0'a yakın. */
function sketch(font, gids, size, x, y, box) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, box, false);
  pix.clear(255);
  const text = new mupdf.Text();
  for (const g of gids) {
    text.showGlyph(font, [size, 0, 0, -size, x, y], g, 0);
    x += font.advanceGlyph(g) * size;
  }
  const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
  dev.fillText(text, mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, [0], 1);
  dev.close();
  const out = darkness(pix, box);
  dev.destroy(); text.destroy(); pix.destroy();
  return out;
}

/** Mürekkebin başladığı ve bittiği yer, yazı boyuna oranla */
function inkEdges(font, gids) {
  const size = 40;
  const w = Math.ceil(gids.reduce((n, g) => n + font.advanceGlyph(g), 0) * size) + 40;
  const px = sketch(font, gids, size, 20, 45, [0, 0, w, 60]);
  let [a, b] = [w, 0];
  for (let i = 0; i < px.length; i++) if (px[i] > 100) { a = Math.min(a, i % w); b = Math.max(b, i % w + 1); }
  return [(a - 20) / size, (b - 20) / size];
}

function darkness(pix, [x0, y0, x1, y1]) {
  const [w, h] = [x1 - x0, y1 - y0];
  const [px, stride, ox, oy] = [pix.getPixels(), pix.getStride(), x0 - pix.getX(), y0 - pix.getY()];
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = 255 - px[(y + oy) * stride + x + ox];
  return out;
}

/** Tarama biraz bulanıktır; iki görüntü aynı ölçüde yumuşatılır. */
function soften(a, w, h) {
  const out = new Float32Array(a.length);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    out[i] = (a[i] * 4 + (a[i - 1] + a[i + 1] + a[i - w] + a[i + w]) * 2 + a[i - w - 1] + a[i - w + 1] + a[i + w - 1] + a[i + w + 1]) / 16;
  }
  return out;
}

/** İki görüntünün benzerliği (-1…1); a, dy satır kaydırılır. */
function likeness(a, b, w, h, dy) {
  let [n, sa, sb, aa, bb, ab] = [0, 0, 0, 0, 0, 0];
  for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) for (let x = 0; x < w; x++) {
    const p = a[(y + dy) * w + x];
    const q = b[y * w + x];
    n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q;
  }
  const d = Math.sqrt((aa - sa * sa / n) * (bb - sb * sb / n));
  return d > 0 ? (ab - sa * sb / n) / d : 0;
}

/** lines: [{text, origin, width, size, dir}] (punto). Her biri için {tag, size, drop: taban çizgisinin aşağıya kayması}; bulunamazsa size null. Yazı tipleri hazır değilse null */
export function scanStyles(page, lines) {
  const none = { tag: "", size: null, drop: 0 };
  const list = candidates();
  if (!list.length) return null;
  if (!lines.length) return [];
  const [bx0, by0, bx1, by1] = page.getBounds().map((v, i) => (i < 2 ? Math.floor : Math.ceil)(v * SCALE));
  const sheet = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [bx0, by0, bx1, by1], false);
  sheet.clear(255);
  const dev = new mupdf.DrawDevice(mupdf.Matrix.scale(SCALE, SCALE), sheet);
  page.runPageContents(dev, mupdf.Matrix.identity);
  dev.close();
  dev.destroy();
  const found = lines.map((line) => {
    const text = line.text.replace(/\s+/g, " ").trim();
    const letters = text.replace(/[^\p{L}\p{N}]/gu, "").length;
    if (letters < 3 || !(line.dir[0] > 0.99) || line.width < 6) return null;
    const [x, y, size] = [line.origin[0] * SCALE, line.origin[1] * SCALE, line.size * SCALE];
    const box = [x - 4, y - size * 1.05, x + line.width * SCALE + 4, y + size * 0.35]
      .map((v, i) => (i < 2 ? Math.floor(v) : Math.ceil(v)));
    if (box[0] < bx0 || box[1] < by0 || box[2] > bx1 || box[3] > by1) return null;
    const [w, h] = [box[2] - box[0], box[3] - box[1]];
    const real = soften(darkness(sheet, box), w, h);
    const tries = list.map(({ tag, font }) => {
      const gids = [...text].map((c) => font.encodeCharacter(c.codePointAt(0)));
      if (gids.includes(0)) return null;
      // Kutu mürekkebin kenarlarındadır; harflerin yan boşluğu çizilerek ölçülür
      const [left, right] = inkEdges(font, gids);
      const top = { tag, score: -1, fit: (line.width * SCALE) / (right - left) };
      // Satırın taban çizgisi harflere bakılarak tahmin edilmiştir; yukarı aşağı da aranır
      top.test = (factors, shifts, heights) => {
        for (const f of factors) for (const dx of shifts) {
          const s = top.fit * f;
          const mine = soften(sketch(font, gids, s, x - left * s + dx, y, box), w, h);
          for (const dy of heights) {
            const score = likeness(mine, real, w, h, dy);
            if (score > top.score) Object.assign(top, { score, size: s / SCALE, dy });
          }
        }
        return top;
      };
      return top.test([0.99, 1.005], [0], [-6, -4, -2, 0, 2, 4, 6]);
    }).filter(Boolean).sort((p, q) => q.score - p.score);
    // En iyi ailenin bütün biçimleri, ona yakın adaylar ve düz Arial daha ince ayarla yeniden ölçülür
    const plain = tries.find((p) => !p.tag);
    const family = (p) => p.tag.split("-")[0];
    const close = (tries[0]?.score ?? 0) - 0.15;
    for (const p of tries.filter((q) => q === plain || q.score > close || family(q) === family(tries[0]))) p.test([0.98, 0.99, 1, 1.01, 1.02], [-1, 0, 1], [p.dy - 1, p.dy, p.dy + 1]);
    // Başa baş kalırsa kalın veya eğik olmayan seçilir
    const worth = (p) => p.score - (p.tag.includes("-") ? 0.015 : 0);
    let best = tries.reduce((p, q) => (p && worth(p) >= worth(q) ? p : q), null);
    if (!best) return null;
    // Fark belirsizse düz Arial kalır
    if (plain && best.score - plain.score < 0.02) best = plain;
    return best.score > 0.5 && best.size > line.size * 0.7 && best.size < line.size * 1.4 ? { tag: best.tag, size: best.size, drop: -best.dy / SCALE, letters } : null;
  });
  sheet.destroy();
  // Kısa veya okunamayan yazılar sayfanın genel yazı tipini alır
  const votes = new Map();
  for (const f of found) if (f) votes.set(f.tag.split("-")[0], (votes.get(f.tag.split("-")[0]) ?? 0) + f.letters);
  const usual = [...votes].reduce((a, b) => (a && a[1] >= b[1] ? a : b), null)?.[0] ?? "";
  return found.map((f) => (f ? { tag: f.tag, size: f.size, drop: f.drop } : { ...none, tag: usual }));
}
