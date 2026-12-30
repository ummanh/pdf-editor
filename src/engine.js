// PDF işlemleri: metni bulma, değiştirme, ekleme, geri alma, kaydetme.
import * as mupdf from "../mupdf/mupdf.js";
import { deleteImage, findImages, loadImage, mapRect, orderImage, pageStream, placeNewImage, replaceImage, setInk, transformImage } from "./content.js";
import { diffPage } from "./diff.js";
import { UserError } from "./errors.js";
import { findFonts, fontBytes, styleOf } from "./fonts.js";
import { fieldStyle, findFields, setField } from "./forms.js";
import { MARK_FONT, clearMarks, drawImage, markKinds, opacityState, place, withOpacity, wrapMark } from "./marks.js";
import { changePrice, hasPrice } from "./prices.js";
import { planRow } from "./rows.js";
import { addShape, annotations, deleteShapes, findShapes, moveShape } from "./shapes.js";
import { scanStyles } from "./scan.js";
import { compare, readTable, toCells } from "./sheet.js";
import { LEVELS, imageSizes, shrinkImage } from "./shrink.js";

const MAX_UNDO = 50;

const num = (n) => (Math.abs(n) < 1e-6 ? "0" : n.toFixed(4));
const hex4 = (n) => n.toString(16).padStart(4, "0");
const OCR_FONT = "PEdOCR"; // yazı tanımayla eklenen görünmez yazının işareti
const openPdf = (bytes) => mupdf.Document.openDocument(bytes, "application/pdf");
const isSpace = (c) => /^\s*$/.test(c);

export class PdfEditor {
  static undoBytes = 400e6;

  constructor(bytes, password = null) {
    this.undoStack = [];
    this.redoStack = [];
    this.fontsAdded = false;
    this.password = null; // kaydederken konacak şifre
    this.#load(openChecked(bytes, password));
    if (password && this.doc.needsPasswordOriginally) this.password = password;
    this.scanned = new Map(); // taranmış yazıların görüntüden bulunan biçimi
    this.markSaved();
  }

  /** Her resim bir A4 sayfasına sığdırılır; yatay resmin sayfası da yatay olur. */
  static fromImages(list) {
    const doc = new mupdf.PDFDocument();
    for (const bytes of list) {
      const img = loadImage(bytes);
      const [iw, ih] = [img.getWidth(), img.getHeight()];
      const [W, H] = iw > ih ? [842, 595] : [595, 842];
      const f = Math.min(W / iw, H / ih);
      const m = [iw * f, 0, 0, ih * f, (W - iw * f) / 2, (H - ih * f) / 2];
      doc.insertPage(-1, doc.addPage([0, 0, W, H], 0, { XObject: { Im: doc.addImage(img) } }, `q ${m.map(num).join(" ")} cm /Im Do Q`));
      img.destroy();
    }
    const bytes = doc.saveToBuffer("compress=yes").asUint8Array().slice();
    doc.destroy();
    return new PdfEditor(bytes);
  }

  /** Değişiklik özeti bu andan sonraki değişiklikleri gösterir. */
  markSaved() {
    this.original = this.#snapshot();
    this.touched = new Set(); // yazısı değişmiş olabilecek sayfaların nesne numaraları
  }

  /** Yedekten açılan belgenin özeti diskteki asıl dosyayla karşılaştırılır. */
  compareWith(bytes, password = null) {
    const other = new PdfEditor(bytes, password);
    this.original = other.original;
    this.touched = null;
    other.close();
  }

  /** Belge kapatılınca belleği bırakır; sonra kullanılmaz. */
  close() {
    this.doc.destroy();
    this.undoStack = this.redoStack = [];
    this.original = null;
  }

  /** Kaydedilmemiş yazı değişiklikleri: {texts: [{page, from, to}], added, removed} (eklenen ve silinen sayfa sayıları) */
  changes() {
    const old = openPdf(this.original);
    try {
      // Sayfa nesnelerinin numarası sıralama ve geri almada değişmez
      const before = new Map(Array.from({ length: old.countPages() }, (_, i) => [old.findPage(i).asIndirect(), i]));
      const texts = [];
      let added = 0;
      const seen = (list) => list.filter((s) => !s.ocr);
      for (let i = 0; i < this.doc.countPages(); i++) {
        const id = this.doc.findPage(i).asIndirect();
        if (!before.has(id)) { added++; continue; }
        if (this.touched && !this.touched.has(id)) { before.delete(id); continue; }
        const page = old.loadPage(before.get(id));
        before.delete(id);
        const was = seen(this.#segments(page));
        const filled = findFields(page);
        page.destroy();
        const now = seen(this.segments(i));
        const fields = this.#withPage(i, findFields);
        if (filled.length === fields.length) fields.forEach((f, k) => {
          const show = (v) => (v === true ? "☑" : v === false ? "☐" : v || null);
          if (f.value !== filled[k].value) texts.push({ page: i, from: show(filled[k].value), to: show(f.value), label: f.label });
        });
        if (was.length === now.length && was.every((s, k) => s.text === now[k].text)) continue;
        texts.push(...diffPage(was, now).map((d) => ({ page: i, ...d })));
      }
      return { texts, added, removed: before.size };
    } finally {
      old.destroy();
    }
  }

  #load(doc) {
    this.doc?.destroy();
    this.doc = doc;
    this.fontCache = new Map(); // Yazı tipi nesneleri belgeye bağlı
    this.usedGlyphs = new Map(); // yazı tipi nesnesinin numarası → kullanılan glif → karakter
  }

  #snapshot() {
    return this.doc.saveToBuffer("").asUint8Array().slice();
  }

  #withPage(index, fn) {
    const page = this.doc.loadPage(index);
    try {
      return fn(page);
    } finally {
      page.destroy();
    }
  }

  pages() {
    return Array.from({ length: this.doc.countPages() }, (_, i) =>
      this.#withPage(i, (p) => {
        const [x0, y0, x1, y1] = p.getBounds();
        return { width: x1 - x0, height: y1 - y0 };
      }));
  }

  render(index, scale, turn = 0, jpeg = false) {
    return this.#withPage(index, (p) => {
      const pix = p.toPixmap(mupdf.Matrix.concat(mupdf.Matrix.scale(scale, scale), mupdf.Matrix.rotate(turn)), mupdf.ColorSpace.DeviceRGB, false, true);
      if (jpeg) pix.setResolution(Math.round(scale * 72), Math.round(scale * 72));
      const png = (jpeg ? pix.asJPEG(90, false) : pix.asPNG()).slice();
      pix.destroy();
      return png;
    });
  }

  /** Sayfadaki düzenlenebilir metin parçaları (tablo hücresi, satır vb.). */
  segments(index) {
    return this.#withPage(index, (p) => this.#segments(p));
  }

  #segments(page) {
    const segs = [];
    let cur = null;
    let dir = [1, 0];
    const flush = () => {
      if (!cur) return;
      while (cur.chars.length && isSpace(cur.chars.at(-1).c)) cur.chars.pop();
      if (cur.chars.length) {
        const first = cur.chars[0];
        const last = cur.chars.at(-1);
        const xs = cur.chars.flatMap((k) => [k.quad[0], k.quad[2], k.quad[4], k.quad[6]]);
        const ys = cur.chars.flatMap((k) => [k.quad[1], k.quad[3], k.quad[5], k.quad[7]]);
        segs.push({
          id: segs.length,
          text: cur.chars.map((k) => k.c).join(""),
          bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
          origin: first.origin,
          width: (last.end[0] - first.origin[0]) * cur.dir[0] + (last.end[1] - first.origin[1]) * cur.dir[1],
          // Taşırken harf aralıkları aynen korunsun diye her harfin satır içindeki yeri
          along: cur.chars.map((k) => (k.origin[0] - first.origin[0]) * cur.dir[0] + (k.origin[1] - first.origin[1]) * cur.dir[1]),
          ocr: cur.font.includes(OCR_FONT),
          dir: cur.dir, size: cur.size, color: cur.color, font: cur.font, ...cur.style,
        });
      }
      cur = null;
    };
    const st = page.toStructuredText("preserve-whitespace");
    st.walk({
      beginLine: (_b, _w, d) => { flush(); dir = [...d]; },
      endLine: flush,
      onChar: (c, origin, font, size, quad, color) => {
        const name = font.getName();
        if (name.includes(MARK_FONT)) return; // filigran ve sayfa numarası
        // Harfin bittiği nokta: sağ alt köşenin yazı yönündeki izdüşümü
        const adv = (quad[6] - origin[0]) * dir[0] + (quad[7] - origin[1]) * dir[1];
        const end = [origin[0] + adv * dir[0], origin[1] + adv * dir[1]];
        const rgb = color.length === 3 ? [...color] : [color[0] ?? 0, color[0] ?? 0, color[0] ?? 0];
        if (cur) {
          const last = cur.chars.findLast((k) => !isSpace(k.c)) ?? cur.chars[0];
          const gap = (origin[0] - last.end[0]) * dir[0] + (origin[1] - last.end[1]) * dir[1];
          const drift = Math.abs((origin[0] - last.origin[0]) * dir[1] - (origin[1] - last.origin[1]) * dir[0]);
          const sameStyle = cur.font === name && Math.abs(cur.size - size) < 0.1 && String(cur.color) === String(rgb);
          if (!isSpace(c) && (!sameStyle || gap > size * 1.5 || gap < -size || drift > size * 0.2)) flush();
        }
        if (!cur) {
          if (isSpace(c)) return;
          const s = styleOf(name);
          cur = {
            chars: [], dir, size, color: rgb, font: name,
            style: { bold: s.bold || font.isBold(), italic: s.italic || font.isItalic(), serif: font.isSerif(), mono: font.isMono() },
          };
        }
        cur.chars.push({ c, origin: [...origin], quad: [...quad], end });
      },
    });
    st.destroy();
    flush();
    this.#markHidden(page, segs);
    for (const s of segs) s.align = detectAlign(s, segs);
    // İpucu olmayan sütunlar sayfanın genel hizasını alır
    const count = (a) => segs.filter((s) => s.align === a).length;
    const usual = ["left", "center", "right"].reduce((m, a) => (count(a) > count(m) ? a : m));
    for (const s of segs) s.align ??= usual;
    return segs;
  }

  /** Tarayıcının kendi eklediği görünmez yazı da tanınmış yazı sayılır; yazı tipi bilgisine güvenilmez. */
  #markHidden(page, segs) {
    if (!segs.some((s) => !s.ocr) || !/(^|\s)3\s+Tr\b/.test(pageStream(page))) return;
    const spots = new Set();
    const spot = (x, y) => `${Math.round(x * 4)},${Math.round(y * 4)}`;
    const device = new mupdf.Device({ ignoreText: (text, ctm) => text.walk({
      showGlyph: (_f, trm) => { const [, , , , x, y] = mupdf.Matrix.concat(trm, ctm); spots.add(spot(x, y)); },
    }) });
    page.runPageContents(device, mupdf.Matrix.identity);
    device.close();
    for (const s of segs) if (!s.ocr && spots.has(spot(...s.origin))) Object.assign(s, { ocr: true, font: OCR_FONT, bold: false, italic: false, serif: false, mono: false });
  }

  /** Tarayıcının yazılarına görüntüdeki biçimi verir: {font, bold, italic, size}. */
  #withStyles(page, segs) {
    const id = page.getObject().asIndirect();
    const name = (s) => `${id}|${key(s)}`;
    const raw = segs.filter((s) => s.ocr && s.font === OCR_FONT);
    const fresh = raw.filter((s) => !this.scanned.has(name(s)));
    if (fresh.length) scanStyles(page, fresh)?.forEach((style, i) => this.scanned.set(name(fresh[i]), style));
    for (const s of raw) {
      if (!this.scanned.has(name(s))) continue;
      const { tag, size } = this.scanned.get(name(s));
      Object.assign(s, { font: OCR_FONT + tag, size: size ?? s.size, ...styleOf(tag) });
    }
    return segs;
  }

  /** Sayfadaki seçilebilir her şey: {texts, images}. */
  items(index) {
    return this.#withPage(index, (p) => {
      const fields = findFields(p);
      // Form kutusunun içindeki yazı alanın kendisinden değiştirilir
      const free = (s) => !fields.some((f) => s.bbox[0] > f.bbox[0] - 2 && s.bbox[2] < f.bbox[2] + 2 && s.origin[1] > f.bbox[1] && s.origin[1] < f.bbox[3]);
      return {
        texts: this.#withStyles(p, this.#segments(p)).filter(free),
        images: findImages(p).map(({ id, bbox, target }) => ({ id, bbox, ink: !!target.ink })),
        shapes: findShapes(p), fields,
      };
    });
  }

  /** text boşsa parça silinir. opts: {size, color, bold, italic, align} */
  replace(index, id, text, opts = {}) {
    this.#onPage(index, (page) => this.#editTexts(page, [{ id, text, opts }]));
  }

  moveText(index, id, dx, dy) {
    this.#onPage(index, (page) => this.#editTexts(page, [{ id, dx, dy }]));
  }

  addText(index, x, y, text, opts = {}) {
    this.#onPage(index, (page) => this.#append(page, this.#compose(page, text, {
      origin: [x, y], width: 0, dir: [1, 0], size: 11, color: [0, 0, 0],
      font: "Calibri", bold: false, italic: false, align: "left", ...opts,
    })));
  }

  /** Resmin görünen alanını ekrandaki yeni kutuya taşır/boyutlandırır. */
  placeImage(index, id, box) {
    this.#onPage(index, (page) => this.#placeImage(page, this.#image(page, id), box));
  }

  replaceImage(index, id, bytes) {
    this.#onPage(index, (page) => replaceImage(this.doc, page, this.#image(page, id), bytes));
  }

  deleteImage(index, id) {
    this.deleteItems(index, { images: [id] });
  }

  /** ink: imza ve kaşe gibi, beyazı altını kapatmasın */
  addImage(index, bytes, center, max, ink = false) {
    let box;
    this.#onPage(index, (page) => { box = placeNewImage(this.doc, page, bytes, center, max, ink); });
    return box;
  }

  setInk(index, id, on) {
    this.#onPage(index, (page) => setInk(this.doc, page, this.#image(page, id), on));
  }

  orderImage(index, id, front) {
    this.#onPage(index, (page) => orderImage(this.doc, page, this.#image(page, id), front));
  }

  addShape(index, type, from, to, style) {
    this.#onPage(index, (page) => addShape(page, type, from, to, style));
  }

  /** Birlikte seçilenleri tek adımda taşır: her listede {id, dx, dy}. */
  moveItems(index, { texts = [], images = [], shapes = [] }) {
    this.#onPage(index, (page) => {
      if (texts.length) this.#editTexts(page, texts);
      this.#eachImage(page, images.map((m) => m.id), (image, i) => {
        const { dx, dy } = images[i];
        const [x0, y0, x1, y1] = image.bbox;
        this.#placeImage(page, image, [x0 + dx, y0 + dy, x1 + dx, y1 + dy]);
      });
      for (const { id, dx, dy } of shapes) moveShape(page, id, dx, dy);
    });
  }

  deleteItems(index, { texts = [], images = [], shapes = [] }) {
    this.#onPage(index, (page) => {
      if (texts.length) this.#editTexts(page, texts.map((id) => ({ id, text: "" })));
      this.#eachImage(page, images, (image) => deleteImage(this.doc, page, image));
      if (shapes.length) deleteShapes(page, shapes);
    });
  }

  /** Alanı kapatır; altındaki yazı ve resim parçası yalnızca örtülmez, dosyadan da silinir. */
  cover(index, box, color = null) {
    this.#onPage(index, (page) => {
      color ??= samplePaper(page, box).back; // renk verilmezse zemin rengi
      this.#noRedactions(page);
      page.createAnnotation("Redact").setRect(box);
      page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_PIXELS,
        mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
      this.#append(page, this.#fill(page, box, color));
    });
  }

  /** Tıklanan yazının satırının altına kopyasını ekler veya satırı siler. */
  tableRow(index, id, action) {
    this.#onPage(index, (page) => {
      const segs = this.#segments(page);
      if (!segs[id]) throw new UserError("err.gone");
      const images = findImages(page);
      const shapes = findShapes(page);
      const { step, inRow, moving, draw } = planRow(page, segs, segs[id], action, [...images, ...shapes].map((o) => o.bbox));
      const redraw = () => page.getObject().put("Contents", this.doc.addStream(Buffer.from(draw(), "latin1"), {}));
      const row = segs.filter((s) => inRow(s.bbox));
      const move = segs.filter((s) => moving(s.bbox) && !inRow(s.bbox)).map((s) => ({ id: s.id, dx: 0, dy: step }));
      if (action === "insert") this.#editTexts(page, move, row.map((s) => ({ id: s.id, dy: step })), redraw);
      else this.#editTexts(page, [...move, ...row.map((s) => ({ id: s.id, text: "" }))], [], redraw);
      const below = images.filter((m) => moving(m.bbox));
      this.#eachImage(page, below.map((m) => m.id), (image) => {
        const [x0, y0, x1, y1] = image.bbox;
        this.#placeImage(page, image, [x0, y0 + step, x1, y1 + step]);
      });
      for (const s of shapes) if (moving(s.bbox)) moveShape(page, s.id, 0, step);
    });
  }

  #image(page, id) {
    const image = findImages(page)[id];
    if (!image) throw new UserError("err.gone");
    return image;
  }

  #placeImage(page, image, [x0, y0, x1, y1]) {
    const [a, b, c, d] = image.bbox;
    const sx = (x1 - x0) / (c - a);
    const sy = (y1 - y0) / (d - b);
    transformImage(this.doc, page, image, [sx, 0, 0, sy, x0 - a * sx, y0 - b * sy]);
  }

  /** Her değişiklikte sıra numaraları kayabildiği için resimler ilk yerlerinden tanınır. */
  #eachImage(page, ids, fn) {
    if (!ids.length) return;
    const first = findImages(page);
    ids.forEach((id, i) => {
      if (!first[id]) throw new UserError("err.gone");
      const off = (m) => m.bbox.reduce((n, v, k) => n + Math.abs(v - first[id].bbox[k]), 0) + Math.abs(m.id - id) * 1e-4;
      fn(findImages(page).reduce((a, b) => (off(b) < off(a) ? b : a)), i);
    });
  }

  #noRedactions(page) {
    if (annotations(page).some((a) => a.getType() === "Redact")) throw new UserError("err.redactions");
  }

  /**
   * Yazıları topluca düzenler. edits: {id, text?, opts?, dx?, dy?}; text yoksa yazı aynen taşınır, boşsa silinir.
   * copies: yerinde kalıp dy kadar aşağıya kopyalanacaklar. between: eski yazılar silinince, yenileri konmadan önce çalışır.
   */
  #editTexts(page, edits, copies = [], between = null) {
    const segs = this.#withStyles(page, this.#segments(page));
    if ([...edits, ...copies].some((e) => !segs[e.id])) throw new UserError("err.gone");
    this.#noRedactions(page);
    const glyphs = new Map();
    for (const e of [...edits, ...copies]) {
      const { font } = segs[e.id];
      if (!glyphs.has(font)) glyphs.set(font, embeddedGlyphs(page, font));
    }
    const under = new Map(edits.filter((e) => segs[e.id].ocr).map((e) => [e.id, samplePaper(page, segs[e.id].bbox)]));
    if (edits.length) this.#erase(page, edits.map((e) => segs[e.id]));
    const old = new Set(edits.map((e) => key(segs[e.id])));
    if (edits.length && this.#segments(page).some((s) => old.has(key(s)))) throw new UserError("err.formField");
    between?.();
    let ops = "";
    for (const { id, text, opts, dx = 0, dy = 0 } of [...edits, ...copies]) {
      const seg = segs[id];
      const at = { ...seg, origin: [seg.origin[0] + dx, seg.origin[1] + dy] };
      const paper = under.get(id);
      if (paper) {
        // Taranmış yazı resmin parçası: üstü kâğıt rengiyle kapatılıp gerçek yazı konur
        const [x0, y0, x1, y1] = seg.bbox;
        ops += this.#fill(page, [x0 - 1, y0, x1 + 1, y1], paper.back);
        Object.assign(at, { font: seg.font.includes("Serif") ? "Times New Roman" : seg.font.includes("Calibri") ? "Calibri" : "Arial", color: paper.ink, along: null });
      }
      if (text === undefined) ops += this.#compose(page, seg.text, at, glyphs.get(seg.font));
      else if (text.trim()) ops += this.#compose(page, text, { ...at, ...opts, ...(paper && opts?.color && opts.color.every((v, i) => Math.abs(v - seg.color[i]) < 0.01) ? { color: paper.ink } : {}), along: null }, glyphs.get(seg.font));
    }
    if (ops) this.#append(page, ops);
  }

  // ---- Bul ve değiştir

  find(query, matchCase = false) {
    const q = fold(query, matchCase);
    const hits = [];
    if (!q.trim()) return hits;
    for (let page = 0; page < this.doc.countPages(); page++) {
      for (const s of this.segments(page)) {
        const t = fold(s.text, matchCase);
        for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) {
          const n = [...s.text.slice(0, i)].length;
          const from = s.along[n] ?? 0;
          const to = s.along[n + [...query].length] ?? s.width;
          const flat = Math.abs(s.dir[0] - 1) < 0.01;
          const [x0, y0, x1, y1] = s.bbox;
          hits.push({ page, id: s.id, start: i, bbox: flat ? [s.origin[0] + from, y0, s.origin[0] + to, y1] : [x0, y0, x1, y1] });
        }
      }
    }
    return hits;
  }

  /** only: yalnızca bu eşleşme {page, id, start}; yoksa hepsi. Değişen eşleşme sayısını döndürür. */
  replaceText(query, replacement, matchCase = false, only = null) {
    const hits = only ? [only] : this.find(query, matchCase);
    if (!hits.length) return 0;
    const bySeg = new Map();
    for (const h of hits) {
      const k = `${h.page}:${h.id}`;
      if (!bySeg.has(k)) bySeg.set(k, []);
      bySeg.get(k).push(h);
    }
    this.#editAcross([...bySeg.values()].map((list) => ({ page: list[0].page, id: list[0].id, list })), ({ list }, seg) => {
      let text = seg.text;
      for (const { start } of [...list].sort((a, b) => b.start - a.start)) {
        if (fold(text.slice(start, start + query.length), matchCase) !== fold(query, matchCase)) throw new UserError("err.gone");
        text = text.slice(0, start) + replacement + text.slice(start + query.length);
      }
      return text;
    });
    return hits.length;
  }

  // ---- Toplu fiyat

  /** Belgedeki fiyat sütunları: {label, items: [{page, id}]}. */
  priceColumns() {
    return this.#priceColumns(this.#allSegments()).map(({ label, items }) => ({ label, items }));
  }

  #allSegments() {
    return Array.from({ length: this.doc.countPages() }, (_, i) => this.segments(i));
  }

  #priceColumns(pages) {
    const cols = [];
    for (const [page, segs] of pages.entries()) {
      for (const s of segs) {
        if (!hasPrice(s.text)) continue;
        const [x0, y0, x1] = s.bbox;
        let col = cols.find((c) => Math.abs(c.mid - (x0 + x1) / 2) < 12 || Math.abs(c.x0 - x0) < 2 || Math.abs(c.x1 - x1) < 2);
        if (!col) {
          const head = segs.filter((h) => h.bbox[3] <= y0 + 1 && h.bbox[0] < x1 && h.bbox[2] > x0 && /\p{L}/u.test(h.text) && !hasPrice(h.text));
          cols.push(col = {
            mid: (x0 + x1) / 2, x0, x1, items: [],
            label: head.reduce((a, b) => (!a || b.bbox[3] > a.bbox[3] ? b : a), null)?.text.trim() ?? "",
          });
        }
        col.items.push({ page, id: s.id });
      }
    }
    return cols.sort((a, b) => a.x0 - b.x0);
  }

  // ---- Excel

  #table() {
    const pages = this.#allSegments();
    return readTable(pages, this.#priceColumns(pages));
  }

  /** Fiyat tablosunun Excel hücreleri; fiyat yoksa null */
  exportTable(heads) {
    const table = this.#table();
    return table.rows.length ? toCells(table, heads) : null;
  }

  compareTable(sheet) {
    return compare(sheet, this.#table());
  }

  /** list: [{page, id, from, to}]; bu sırada değişmiş yazıya dokunmaz. */
  setTexts(list) {
    if (list.length) this.#editAcross(list, ({ from, to }, seg) => {
      if (seg.text.trim() !== from) throw new UserError("err.gone");
      return to;
    });
    return list.length;
  }

  /** items: [{page, id}] ya da null (belgedeki bütün fiyatlar) */
  previewPrices(items, change) {
    const loose = !!items;
    const list = items ?? this.priceColumns().flatMap((c) => c.items);
    const pages = new Map();
    const out = [];
    for (const { page, id } of list) {
      if (!pages.has(page)) pages.set(page, this.segments(page));
      const from = pages.get(page)[id]?.text;
      const to = from === undefined ? null : changePrice(from, change, loose);
      if (to !== null) out.push({ page, id, from, to: Number.isNaN(to) ? null : to });
    }
    return out;
  }

  changePrices(items, change) {
    const list = this.previewPrices(items, change);
    if (list.some((p) => p.to === null)) throw new UserError("err.priceNegative");
    const edits = list.filter((p) => p.from !== p.to);
    if (edits.length) this.#editAcross(edits, (e) => e.to);
    return edits.length;
  }

  #editAcross(list, textOf) {
    this.#operation(() => {
      for (const index of new Set(list.map((e) => e.page))) {
        this.touched?.add(this.doc.findPage(index).asIndirect());
        this.#withPage(index, (page) => {
          const segs = this.#segments(page);
          this.#editTexts(page, list.filter((e) => e.page === index).map((e) => {
            if (!segs[e.id]) throw new UserError("err.gone");
            return { id: e.id, text: textOf(e, segs[e.id]) };
          }));
        });
      }
    });
  }

  // ---- Form

  setField(index, id, value) {
    this.#onPage(index, (page) => {
      if (!setField(page, id, value, (w, text) => this.#drawField(page, w, text))) throw new UserError("err.fieldLocked");
    });
  }

  /** Form kutusunun görünümünü kurulu yazı tipiyle çizer. */
  #drawField(page, widget, value) {
    const [x0, y0, x1, y1] = widget.getBounds();
    const [w, h] = [x1 - x0, y1 - y0];
    const style = fieldStyle(widget);
    const many = widget.isText() && widget.isMultiline();
    const size = style.size || Math.min(12, h * 0.7);
    const base = { width: w - 4, dir: [1, 0], size, color: style.color, font: "Arial", bold: false, italic: false, align: style.align };
    const { font } = this.#font(value.replace(/\s+/g, " "), base, null);
    const wide = (t) => [...t].reduce((n, c) => n + font.advanceGlyph(font.encodeCharacter(c.codePointAt(0))), 0) * size;
    const rows = [];
    for (const part of many ? value.split(/\r\n|\r|\n/) : [value]) {
      let line = "";
      for (const word of part.split(" ")) {
        const next = line ? `${line} ${word}` : word;
        if (many && line && wide(next) > w - 4) { rows.push(line); line = word; } else line = next;
      }
      rows.push(line);
    }
    const res = this.doc.newDictionary();
    // Kutunun kendi düzleminde çizilir: sol üst köşe (0, h)
    const frame = { getTransform: () => [1, 0, 0, -1, 0, h], getObject: () => ({ getInheritable: () => res }) };
    const first = many ? 2 + size * 0.8 : h / 2 + size * 0.35;
    const text = rows.map((r, i) => (r.trim() ? this.#compose(frame, r, { ...base, origin: [2, first + i * size * 1.2] }) : "")).join("");
    const obj = widget.getObject();
    const old = obj.get("AP").get("N");
    const back = old.isStream() ? Buffer.from(old.readStream().asUint8Array()).toString("latin1").split("/Tx BMC")[0] : "";
    if (old.isStream() && old.get("Resources").isDictionary()) old.get("Resources").forEach((v, k) => { if (k !== "Font") res.put(k, v); });
    const form = this.doc.addStream(`${back}\n/Tx BMC q 1 1 ${num(w - 2)} ${num(h - 2)} re W n ${text}Q EMC`, {
      Type: this.doc.newName("XObject"), Subtype: this.doc.newName("Form"), BBox: [0, 0, w, h], Resources: res,
    });
    const ap = this.doc.newDictionary();
    ap.put("N", form);
    obj.put("AP", ap);
  }

  // ---- Filigran, logo ve sayfa numarası

  /**
   * mark: {kind: "text", text, color, opacity, flat} | {kind: "logo", bytes, pos, size (sayfa eninin yüzdesi), opacity}
   *     | {kind: "number", pos, total, start, skipFirst, size}
   */
  addMark(mark) {
    this.#operation(() => {
      const count = this.doc.countPages();
      const state = mark.opacity < 1 ? opacityState(this.doc, mark.opacity) : null;
      const img = mark.kind === "logo" ? loadImage(mark.bytes) : null;
      const ref = img && this.doc.addImage(img);
      for (let i = 0; i < count; i++) this.#withPage(i, (page) => {
        clearMarks(this.doc, page, [mark.kind]);
        const bounds = page.getBounds();
        const [, , W, H] = bounds;
        let ops;
        if (mark.kind === "logo") {
          const w = Math.min(W * mark.size / 100, H * 0.9 * img.getWidth() / img.getHeight());
          const h = w * img.getHeight() / img.getWidth();
          ops = drawImage(this.doc, page, ref, [...place(bounds, w, h, mark.pos), w, h]);
        } else if (mark.kind === "number") {
          if (mark.skipFirst && !i) return;
          const text = mark.total ? `${i + mark.start} / ${count + mark.start - 1}` : `${i + mark.start}`;
          const w = this.#markWidth(text) * mark.size;
          const [x, y] = place(bounds, w, mark.size, mark.pos);
          ops = this.#markText(page, text, { origin: [x, y + mark.size * 0.8], size: mark.size, color: [0.2, 0.2, 0.2] });
        } else {
          const one = this.#markWidth(mark.text);
          const span = mark.flat ? W * 0.8 : Math.hypot(W, H) * 0.7;
          const size = Math.min(span / one, H * 0.25);
          const long = Math.hypot(W, H);
          const dir = mark.flat ? [1, 0] : [W / long, -H / long];
          const half = one * size / 2;
          const low = size * 0.35; // taban çizgisi ortanın biraz altında
          ops = this.#markText(page, mark.text, { origin: [W / 2 - dir[0] * half - dir[1] * low, H / 2 - dir[1] * half + dir[0] * low], dir, size, color: mark.color });
        }
        this.#append(page, wrapMark(mark.kind, state ? withOpacity(this.doc, page, state, ops) : ops));
      });
    });
  }

  removeMarks() {
    if (!this.marks().length) return 0;
    this.#operation(() => {
      for (let i = 0; i < this.doc.countPages(); i++) this.#withPage(i, (p) => clearMarks(this.doc, p, ["text", "logo", "number"]));
    });
    return 1;
  }

  /** Belgede bulunan türler */
  marks() {
    return [...new Set(Array.from({ length: this.doc.countPages() }, (_, i) => this.#withPage(i, markKinds)).flat())];
  }

  #markWidth(text) {
    const [{ font, gid }] = this.#ownFont(text, MARK_FONT);
    return [...text].reduce((n, c) => n + font.advanceGlyph(gid(c)), 0);
  }

  #markText(page, text, s) {
    return this.#compose(page, text, { width: 0, dir: [1, 0], align: "left", mark: MARK_FONT, ...s });
  }

  // ---- Küçültme

  /** Küçültülmüş kopyanın baytları; belge değişmez. */
  async shrink(level, onProgress = () => {}) {
    const doc = openPdf(this.save(true));
    try {
      const sizes = new Map();
      for (let i = 0; i < doc.countPages(); i++) {
        const page = doc.loadPage(i);
        imageSizes(page, sizes);
        page.destroy();
      }
      let done = 0;
      for (const image of sizes.values()) {
        shrinkImage(doc, image, LEVELS[level]);
        onProgress(++done / sizes.size);
        await new Promise(setImmediate);
      }
      return this.#finish(doc.saveToBuffer("garbage=deduplicate,compress=yes").asUint8Array().slice());
    } finally {
      doc.destroy();
    }
  }

  // ---- Sayfalar

  /** order: yeni sırayla eski sayfa numaraları; listede olmayan sayfa silinir. */
  arrangePages(order) {
    if (!order.length) throw new UserError("err.lastPage");
    this.#operation(() => this.doc.rearrangePages(order));
  }

  rotatePages(list, degrees) {
    this.#operation(() => {
      for (const i of list) {
        const obj = this.doc.findPage(i);
        const now = obj.getInheritable("Rotate");
        obj.put("Rotate", ((((now.isNumber() ? now.asNumber() : 0) + degrees) % 360) + 360) % 360);
      }
    });
  }

  insertBlank(at) {
    const like = this.pages()[Math.max(0, at - 1)];
    this.#operation(() => this.doc.insertPage(at, this.doc.addPage([0, 0, like.width, like.height], 0, {}, "")));
  }

  insertPdf(at, bytes, password = null) {
    const src = openChecked(bytes, password);
    try {
      this.#operation(() => {
        const map = this.doc.newGraftMap();
        for (let i = 0; i < src.countPages(); i++) {
          map.graftPage(at + i, src, i);
          // graftPage açıklamaları (vurgu, not) almaz; bağlantı ve form alanları başka nesnelere bağlı olduğu için geçilir
          const annots = src.findPage(i).get("Annots");
          if (!annots.isArray()) continue;
          const page = this.doc.findPage(at + i);
          const kept = this.doc.newArray();
          annots.forEach((a) => {
            if (!a.isDictionary() || ["Link", "Widget", "Popup"].includes(a.get("Subtype").asName())) return;
            const copy = src.newDictionary();
            a.forEach((v, k) => { if (!["P", "Parent", "Popup", "IRT"].includes(k)) copy.put(k, v); });
            const ref = this.doc.addObject(map.graftObject(copy));
            ref.put("P", page);
            kept.push(ref);
          });
          if (kept.length) page.put("Annots", kept);
        }
      });
      return src.countPages();
    } finally {
      src.destroy();
    }
  }

  extractPages(list) {
    const copy = openPdf(this.#snapshot());
    try {
      copy.rearrangePages(list);
      return this.#finish(copy.saveToBuffer("garbage=deduplicate,compress=yes").asUint8Array().slice());
    } finally {
      copy.destroy();
    }
  }

  // ---- Yazı tanıma

  /** Yazı tanıma için gri görüntü; harfleri bozan tablo çizgileri silinir. */
  ocrImage(index, scale) {
    return this.#withPage(index, (page) => {
      const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceGray, false, true);
      const table = removeLines(pix, Math.round(scale * 26));
      const png = pix.asPNG().slice();
      pix.destroy();
      return { png, table };
    });
  }

  /** Tanınan kelimeleri görünmez yazı olarak ekler. list: [{page, lines: [[{text, bbox}]]}], bbox punto. Eklenen parça sayısı. */
  addOcr(list) {
    let count = 0;
    const jobs = list.map(({ page, lines }) => ({ page, groups: this.#ocrGroups(page, lines) })).filter((j) => j.groups.length);
    if (!jobs.length) return 0;
    this.#operation(() => {
      for (const { page, groups } of jobs) count += this.#withPage(page, (p) => this.#writeOcr(p, groups));
    });
    return count;
  }

  #ocrGroups(index, lines) {
    const page = this.segments(index).map((s) => s.bbox);
    const taken = ([x0, y0, x1, y1]) => page.some((b) => (x0 + x1) / 2 > b[0] && (x0 + x1) / 2 < b[2] && (y0 + y1) / 2 > b[1] && (y0 + y1) / 2 < b[3]);
    const groups = [];
    for (const words of lines) {
      let g = null;
      for (const w of words) {
        if (!w.text.trim() || taken(w.bbox)) { g = null; continue; }
        const h = w.bbox[3] - w.bbox[1];
        if (g && w.bbox[0] - g.bbox[2] < Math.max(h, g.bbox[3] - g.bbox[1]) * 0.9) {
          g.text += ` ${w.text}`;
          g.bbox = [g.bbox[0], Math.min(g.bbox[1], w.bbox[1]), w.bbox[2], Math.max(g.bbox[3], w.bbox[3])];
        } else groups.push(g = { text: w.text, bbox: [...w.bbox] });
      }
    }
    return groups;
  }

  #writeOcr(p, groups) {
    let ops = "";
    let count = 0;
    const lines = groups.map(({ text, bbox: [x0, y0, x1, y1] }) => {
      // Yazı boyu harflerin kapladığı yükseklikten hesaplanır
      const deep = /[gjpqyçşğ,;()[\]$@/Q]/.test(text) ? 0.2 : 0;
      const tall = /[^a-zçşəı.,;:\-–_ ]|[bdfhklt]/.test(text) ? 0.72 : 0.53;
      const size = (y1 - y0) / (tall + deep);
      return { text, size, origin: [x0, y1 - deep * size], width: x1 - x0, dir: [1, 0] };
    });
    // Biçim, görünmez yazının yazı tipi adında saklanır: PEdOCRSerif-Bold gibi
    const styles = scanStyles(p, lines) ?? lines.map(() => ({ tag: "", size: null, drop: 0 }));
    for (const [i, { text, ...at }] of lines.entries()) {
      const line = this.#compose(p, text, {
        ...at, origin: [at.origin[0], at.origin[1] + styles[i].drop], size: styles[i].size ?? at.size, color: [0, 0, 0], align: "left", hidden: OCR_FONT + (styles[i].tag || "-Plain"),
      });
      if (line) { ops += line; count++; }
    }
    if (ops) this.#append(p, ops);
    return count;
  }

  /** Her değişiklikten önceki hali saklar; hata olursa o hale döner. */
  #operation(fn) {
    const before = this.#snapshot();
    try {
      fn();
    } catch (e) {
      this.#load(openPdf(before));
      throw e;
    }
    this.undoStack.push(before);
    this.redoStack = [];
    let total = this.undoStack.reduce((n, b) => n + b.length, 0);
    while (this.undoStack.length > MAX_UNDO || (total > PdfEditor.undoBytes && this.undoStack.length > 1))
      total -= this.undoStack.shift().length;
  }

  #onPage(index, fn) {
    this.touched?.add(this.doc.findPage(index).asIndirect());
    this.#operation(() => this.#withPage(index, fn));
  }

  #erase(page, segs) {
    for (const { origin: [x, y], dir: [dx, dy], width, size } of segs) {
      // Harflerin yalnızca orta bandı işaretlenir; komşu satır ve hücrelere dokunulmaz.
      const at = (along, up) => [x + dx * along + dy * up, y + dy * along - dx * up];
      const inset = Math.min(0.3, width / 10);
      const lo = size * 0.15;
      const hi = size * 0.4;
      page.createAnnotation("Redact").setQuadPoints([[
        ...at(inset, hi), ...at(width - inset, hi), ...at(inset, lo), ...at(width - inset, lo),
      ]]);
    }
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE,
      mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  }

  /** Sıra: aynı adlı kurulu yazı tipi, belgedeki gömülü yazı tipi, en yakın benzeri. */
  #font(text, style, glyphs) {
    const usable = (entry) => {
      if (![...text].every((c) => entry.gid(c) > 0)) return null;
      entry.ref ??= this.doc.addFont(entry.font);
      // addFont aynı yazı tipi için aynı nesneyi verir; önceki yazıların harfleri eşlemeden silinmesin
      const id = entry.ref.asIndirect();
      if (!this.usedGlyphs.has(id)) this.usedGlyphs.set(id, new Map());
      entry.used = this.usedGlyphs.get(id);
      this.fontsAdded = true;
      return entry;
    };
    const system = findFonts(style.font, style);
    const load = ({ file, subfont, psName }) => {
      const key = `${file}|${subfont}`;
      let entry = this.fontCache.get(key);
      if (!entry) {
        const font = new mupdf.Font(psName, fontBytes(file), subfont);
        entry = { font, gid: (c) => font.encodeCharacter(c.codePointAt(0)), ref: null };
        this.fontCache.set(key, entry);
      }
      return usable(entry);
    };
    const embedded = () => glyphs && usable({
      font: glyphs.font, gid: (c) => (c === "\u00a0" ? glyphs.map.get(" ") : null) ?? glyphs.map.get(c) ?? 0,
      ref: null,
    });
    const first = (list) => {
      for (const f of list) {
        const entry = load(f);
        if (entry) return entry;
      }
      return null;
    };
    const entry = first(system.filter((f) => f.exact))
      ?? (style.bold === glyphs?.bold ? embedded() : null)
      ?? first(system.filter((f) => !f.exact));
    if (!entry) throw new UserError("err.font");
    return entry;
  }

  /** Kopyalama ve arama doğru çalışsın diye glif → karakter eşlemesini yazar. */
  #setUnicodeMap({ ref, used }) {
    const rows = [...used].map(([g, c]) => `<${hex4(g)}> <${[...Array(c.length).keys()].map((i) => hex4(c.charCodeAt(i))).join("")}>`);
    const blocks = [];
    for (let i = 0; i < rows.length; i += 100) {
      const part = rows.slice(i, i + 100);
      blocks.push(`${part.length} beginbfchar\n${part.join("\n")}\nendbfchar`);
    }
    ref.put("ToUnicode", this.doc.addStream(`/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${blocks.join("\n")}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`, {}));
  }

  /** Adıyla işaretli Arial: yazı tanıma ve filigran yazıları böyle tanınır. */
  #ownFont(text, tag) {
    let entry = this.fontCache.get(tag);
    if (!entry) {
      const [f] = findFonts("Arial", {});
      if (!f) throw new UserError("err.font");
      const font = new mupdf.Font(f.psName, fontBytes(f.file), f.subfont);
      // addFont aynı yazı tipini ikinci kez eklemez; adı değişecek nesneler kopyalanır ki düzenlenen yazılar etkilenmesin
      const name = this.doc.newName(tag);
      const copy = (obj, changes) => {
        const d = this.doc.newDictionary();
        obj.forEach((v, k) => d.put(k, v));
        for (const [k, v] of Object.entries(changes)) d.put(k, v);
        return this.doc.addObject(d);
      };
      const plain = this.doc.addFont(font);
      const cid = plain.get("DescendantFonts").get(0);
      const ref = copy(plain, { BaseFont: name, DescendantFonts: [copy(cid, { BaseFont: name, FontDescriptor: copy(cid.get("FontDescriptor"), { FontName: name }) })] });
      entry = { font, ref, gid: (c) => font.encodeCharacter(c.codePointAt(0)), used: new Map() };
      this.fontCache.set(tag, entry);
      this.fontsAdded = true;
    }
    return [entry, [...text].filter((c) => entry.gid(c) > 0).join("").trim()];
  }

  #fill(page, box, color) {
    const [x0, y0, x1, y1] = mapRect(mupdf.Matrix.invert(page.getTransform()), box);
    return `q ${color.map(num).join(" ")} rg ${[x0, y0, x1 - x0, y1 - y0].map(num).join(" ")} re f Q\n`;
  }

  /** Yazının çizim komutlarını hazırlar (sayfaya #append ile eklenir). */
  #compose(page, text, s, glyphs = null) {
    text = s.along ? text.replace(/\s/g, " ") : text.normalize("NFC").replace(/\s+/g, " ").trim();
    let entry;
    if (s.hidden) [entry, text] = this.#ownFont(text, s.hidden);
    else if (s.mark) {
      const [own, left] = this.#ownFont(text, s.mark);
      if (left.length !== text.length) throw new UserError("err.font");
      entry = own;
    }
    else entry = this.#font(text, s, glyphs);
    if (!text) return "";
    const { font, ref } = entry;
    const gids = [...text].map(entry.gid);
    [...text].forEach((c, i) => entry.used.set(gids[i], c));
    this.#setUnicodeMap(entry);
    const width = gids.reduce((w, g) => w + font.advanceGlyph(g), 0) * s.size;
    const shift = s.along ? 0 : s.align === "center" ? (s.width - width) / 2 : s.align === "right" ? s.width - width : 0;
    const [dx, dy] = s.dir;
    const m = mupdf.Matrix.concat(
      [dx, dy, dy, -dx, s.origin[0] + dx * shift, s.origin[1] + dy * shift],
      mupdf.Matrix.invert(page.getTransform()));

    let pen = 0;
    const tj = gids.map((g, i) => {
      // Özgün aralıkla yazı tipinin kendi ilerlemesi arasındaki fark
      const fix = s.along && i ? (pen - s.along[i]) / s.size * 1000 : 0;
      if (s.along) pen = s.along[i];
      pen += font.advanceGlyph(g) * s.size;
      return `${Math.abs(fix) > 0.5 ? ` ${num(fix)} ` : ""}<${hex4(g)}>`;
    }).join("");

    const obj = page.getObject();
    let res = obj.getInheritable("Resources");
    if (!res.isDictionary()) obj.put("Resources", (res = this.doc.newDictionary()));
    let fonts = res.get("Font");
    if (!fonts.isDictionary()) res.put("Font", (fonts = this.doc.newDictionary()));
    const name = `PEd${ref.asIndirect()}`;
    fonts.put(name, ref);

    // Görünmez yazı resimdeki genişliğe uydurulur. Az farkta harf aralığı, çok farkta harf genişliği değişir;
    // ikincisinde okunan yazı boyu aynı kalsın diye boy da ters yönde ayarlanır
    const ratio = s.width / width;
    const loose = ratio > 0.9 && ratio < 1.12;
    const mode = !s.hidden ? "" : loose ? ` 3 Tr ${num((s.width - width) / gids.length)} Tc` : ` 3 Tr ${num(ratio * ratio * 100)} Tz`;
    const size = s.hidden && !loose ? s.size / ratio : s.size;
    return `q BT /${name} ${num(size)} Tf ${s.color.map(num).join(" ")} rg${mode} ${m.map(num).join(" ")} Tm [${tj}] TJ ET Q\n`;
  }

  #append(page, ops) {
    const obj = page.getObject();
    const contents = this.doc.newArray();
    const old = obj.get("Contents");
    contents.push(this.doc.addStream("q\n", {}));
    if (old.isArray()) old.forEach((o) => contents.push(o));
    else if (!old.isNull()) contents.push(old);
    contents.push(this.doc.addStream(`\nQ ${ops}`, {}));
    obj.put("Contents", contents);
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  undo() { this.#step(this.undoStack, this.redoStack); }
  redo() { this.#step(this.redoStack, this.undoStack); }

  #step(from, to) {
    if (!from.length) return;
    to.push(this.#snapshot());
    this.#load(openPdf(from.pop()));
  }

  save(plain = false) {
    // Temizleyerek kaydetmek nesneleri yeniden numaralar; bu yüzden kopya üzerinde yapılır.
    const copy = openPdf(this.#snapshot());
    const bytes = copy.saveToBuffer("garbage=deduplicate,compress=yes").asUint8Array().slice();
    copy.destroy();
    const small = this.fontsAdded ? shrinkFonts(bytes) : bytes;
    return plain ? small : this.#finish(small);
  }

  /** Yedek için hızlı kayıt; şifreli belge yedekte de şifreli kalır. */
  backup() {
    return this.#finish(this.#snapshot());
  }

  setPassword(password) {
    if (password && /[,=]/.test(password)) throw new UserError("err.passwordChars");
    this.password = password || null;
  }

  #finish(bytes) {
    if (!this.password) return bytes;
    const doc = openPdf(bytes);
    try {
      return doc.saveToBuffer(`compress=yes,encrypt=aes-256,user-password=${this.password},owner-password=${this.password}`).asUint8Array().slice();
    } finally {
      doc.destroy();
    }
  }
}

const key = (s) => `${s.text}|${s.origin.map((v) => Math.round(v * 2)).join()}`;

/** Karşılaştırma için: bölünmez boşluk, İ/I/ı/i farkı ve büyük-küçük harf; uzunluk değişmez. */
function fold(text, matchCase) {
  const t = text.replace(/\s/g, " ");
  return matchCase ? t : [...t].map((c) => {
    if ("İIı".includes(c)) return "i";
    const l = c.toLowerCase();
    return l.length === c.length ? l : c;
  }).join("");
}

/** PDF'i açar; şifreliyse şifresi çözülmüş kopyasını döndürür. */
function openChecked(bytes, password) {
  let doc;
  try {
    doc = openPdf(bytes);
  } catch {
    throw new UserError("err.notPdf");
  }
  if (!(doc instanceof mupdf.PDFDocument) || (!doc.needsPassword() && !doc.countPages())) throw new UserError("err.notPdf");
  if (!doc.needsPassword()) return doc;
  if (!password) throw new UserError("password.needed");
  if (!doc.authenticatePassword(password)) throw new UserError("password.wrong");
  const plain = openPdf(doc.saveToBuffer("encrypt=none").asUint8Array().slice());
  doc.destroy();
  plain.needsPasswordOriginally = true;
  return plain;
}

/** Uzun düz çizgileri açık renge boyar; çizgi varsa true. */
function removeLines(pix, least) {
  const w = pix.getWidth();
  const h = pix.getHeight();
  const stride = pix.getStride();
  const px = pix.getPixels();
  const spans = [];
  const scan = (outer, inner, at, add) => {
    for (let a = 0; a < outer; a++) {
      let run = 0;
      for (let b = 0; b <= inner; b++) {
        if (b < inner && px[at(a, b)] < 140) run++;
        else {
          if (run > least) add(a, b - run, b);
          run = 0;
        }
      }
    }
  };
  scan(h, w, (y, x) => y * stride + x, (y, from, to) => spans.push([from, y, to, y + 1]));
  scan(w, h, (x, y) => y * stride + x, (x, from, to) => spans.push([x, from, x + 1, to]));
  // Kalın koyu alanlar (dolu zemin, fotoğraf) çizgi değildir
  if (spans.length > (w + h) * 0.25) return false;
  for (const [x0, y0, x1, y1] of spans)
    for (let y = Math.max(0, y0 - 2); y < Math.min(h, y1 + 2); y++)
      px.fill(235, y * stride + Math.max(0, x0 - 2), y * stride + Math.min(w, x1 + 2));
  return spans.length > 8;
}

/** Taranmış yazının çevresindeki kâğıt ve mürekkep rengi. */
function samplePaper(page, [x0, y0, x1, y1]) {
  const m = mupdf.Matrix.scale(4, 4);
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [x0 - 1, y0, x1 + 1, y1].map((v, i) => (i < 2 ? Math.floor(v * 4) : Math.ceil(v * 4))), false);
  pix.clear(255);
  const dev = new mupdf.DrawDevice(m, pix);
  page.runPageContents(dev, mupdf.Matrix.identity);
  dev.close();
  const px = pix.getPixels();
  const bins = new Map();
  for (let i = 0; i + 2 < px.length; i += 3) {
    const k = (px[i] >> 4) * 256 + (px[i + 1] >> 4) * 16 + (px[i + 2] >> 4);
    const b = bins.get(k) ?? { n: 0, sum: [0, 0, 0] };
    b.n++;
    for (let c = 0; c < 3; c++) b.sum[c] += px[i + c];
    bins.set(k, b);
  }
  const back = [...bins.values()].reduce((a, b) => (b.n > a.n ? b : a));
  const paper = back.sum.map((v) => v / back.n);
  // Harflerin kenarı kâğıda karışıp açılır; mürekkebin rengi en koyu bölümünden alınır
  const far = [];
  for (let i = 0; i + 2 < px.length; i += 3) far.push([Math.hypot(px[i] - paper[0], px[i + 1] - paper[1], px[i + 2] - paper[2]), i]);
  far.sort((a, b) => b[0] - a[0]);
  const top = far[Math.floor(far.length * 0.004)]?.[0] ?? 0;
  const dark = far.filter(([d]) => d >= top * 0.9 && d <= top * 1.15);
  const ink = [0, 1, 2].map((c) => dark.reduce((n, [, i]) => n + px[i + c], 0) / Math.max(1, dark.length) / 255);
  pix.destroy();
  return { back: paper.map((v) => v / 255), ink: top / 255 < 0.2 ? [0, 0, 0] : ink };
}

/** Belgede gömülü TrueType yazı tipinin bu sayfada kullanılan harfleri: {font, map, bold} ya da null. */
function embeddedGlyphs(page, name) {
  const dig = (o, ...keys) => keys.reduce((v, k) => (v.isNull() ? v : v.get(k)), o);
  const fonts = dig(page.getObject().getInheritable("Resources"), "Font");
  let truetype = false;
  if (fonts.isDictionary()) fonts.forEach((f) => {
    const d = f.get("DescendantFonts").isArray() ? dig(f, "DescendantFonts", 0) : f;
    if (f.get("BaseFont").isName() && f.get("BaseFont").asName() === name)
      truetype ||= dig(d, "FontDescriptor", "FontFile2").isStream();
  });
  if (!truetype) return null;
  let found = null;
  const map = new Map();
  const walker = {
    showGlyph(font, _trm, gid, ucs) {
      if (font.getName() !== name || gid <= 0 || ucs <= 0) return;
      found ??= font;
      const c = String.fromCodePoint(ucs);
      if (!map.has(c)) map.set(c, gid);
    },
  };
  const visit = (text) => text.walk(walker);
  const device = new mupdf.Device({ fillText: visit, strokeText: visit, clipText: visit, ignoreText: visit });
  page.runPageContents(device, mupdf.Matrix.identity);
  device.close();
  return found && { font: found, map, bold: styleOf(name).bold || found.isBold() };
}

/** Aynı sütundaki farklı genişlikteki metinlere bakarak hizayı tahmin eder. */
function detectAlign(seg, segs) {
  if (Math.abs(seg.dir[0] - 1) > 0.01) return "left";
  const score = { left: 0, center: 0, right: 0 };
  const [x0, , x1] = seg.bbox;
  for (const o of segs) {
    const [a, , b] = o.bbox;
    if (o === seg || b < x0 || a > x1 || Math.abs(b - a - (x1 - x0)) < 1.5) continue;
    if (Math.abs(a - x0) < 0.5) score.left++;
    // Excel çıktılarında ortalanmış hücreler 1-2 punto kayabiliyor
    if (Math.abs((a + b) / 2 - (x0 + x1) / 2) < 2) score.center++;
    if (Math.abs(b - x1) < 0.5) score.right++;
  }
  if (!score.left && !score.center && !score.right) return null;
  if (score.center > score.left && score.center >= score.right) return "center";
  return score.right > score.left ? "right" : "left";
}

/** Eklenen yazı tiplerini küçültür; görüntü en ufak değişirse küçültmeden vazgeçer. */
function shrinkFonts(bytes) {
  let a, b;
  try {
    a = mupdf.Document.openDocument(bytes, "application/pdf");
    if (a.countPages() > 40) return bytes;
    const work = mupdf.Document.openDocument(bytes, "application/pdf");
    work.subsetFonts();
    const small = work.saveToBuffer("garbage=deduplicate,compress=yes").asUint8Array().slice();
    work.destroy();
    b = mupdf.Document.openDocument(small, "application/pdf");
    const shot = (d, i) => {
      const page = d.loadPage(i);
      const pix = page.toPixmap(mupdf.Matrix.scale(1.5, 1.5), mupdf.ColorSpace.DeviceRGB, false, true);
      const px = Buffer.from(pix.getPixels());
      pix.destroy();
      page.destroy();
      return px;
    };
    for (let i = 0; i < a.countPages(); i++) if (!shot(a, i).equals(shot(b, i))) return bytes;
    return small.length < bytes.length ? small : bytes;
  } catch {
    return bytes; // Küçültme isteğe bağlı; asıl dosya zaten geçerli.
  } finally {
    a?.destroy();
    b?.destroy();
  }
}
