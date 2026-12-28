import test from "node:test";
import assert from "node:assert/strict";
import * as mupdf from "mupdf";
import { PdfEditor } from "../src/engine.js";
import { changePrice } from "../src/prices.js";

const cell = (x, y, t, z = 11) => `BT /F1 ${z} Tf ${x} ${y} Td (${t}) Tj ET\n`;
function pdf(bodies, { size = [0, 0, 400, 300], rotate = 0 } = {}) {
  const doc = new mupdf.PDFDocument();
  const res = doc.addObject({ Font: { F1: doc.addSimpleFont(new mupdf.Font("Helvetica")) } });
  for (const b of bodies) doc.insertPage(-1, doc.addPage(size, rotate, res, b));
  return doc.saveToBuffer("").asUint8Array().slice();
}
const texts = (e, p = 0) => e.segments(p).map((s) => s.text);
const find = (e, t, p = 0) => e.segments(p).find((s) => s.text === t);
const reload = (e, pw) => new PdfEditor(e.save(), pw);
const near = (a, b, tol = 0.3) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < tol, `${a} ≠ ${b}`));
function pixel(e, x, y, p = 0) {
  const page = e.doc.loadPage(p);
  const pix = page.toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false, true);
  const o = Math.floor(y * 2) * pix.getStride() + Math.floor(x * 2) * 3;
  const c = [...pix.getPixels().slice(o, o + 3)];
  page.destroy();
  return c;
}
const list = () => pdf([
  cell(50, 260, "Model") + cell(200, 260, "Soft") + cell(300, 260, "Premium") +
  cell(50, 240, "Phone A") + cell(200, 240, "$149") + cell(300, 240, "$1,239") +
  cell(50, 220, "Phone B") + cell(200, 220, "***") + cell(300, 220, "$99"),
  cell(50, 240, "Phone C") + cell(200, 240, "$80"),
]);

test("fiyat biçimleri korunur", () => {
  const add = (amount, round = "none") => ({ mode: "add", amount, round });
  assert.equal(changePrice("$149", add(10)), "$159");
  assert.equal(changePrice("$995", add(10)), "$1,005");
  assert.equal(changePrice("$1,249", add(-250)), "$999");
  assert.equal(changePrice("1.249,50 TL", add(1000)), "2.249,50 TL");
  assert.equal(changePrice("12,5 ₼", add(1)), "13,5 ₼");
  assert.equal(changePrice("$149", { mode: "percent", amount: 5, round: "none" }), "$156");
  assert.equal(changePrice("$149", { mode: "percent", amount: 5, round: "9" }), "$159");
  assert.equal(changePrice("$149", { mode: "percent", amount: 5, round: "5" }), "$155");
  assert.equal(changePrice("iPhone 16", add(10)), null);
  assert.equal(changePrice("2018", add(10)), null);
  assert.equal(changePrice("120", add(10), true), "130");
  assert.ok(Number.isNaN(changePrice("$5", add(-10))));
});

test("sütun fiyatları toplu değişir, tek adımda geri alınır", () => {
  const e = new PdfEditor(list());
  const cols = e.priceColumns();
  assert.deepEqual(cols.map((c) => [c.label, c.items.length]), [["Soft", 2], ["Premium", 2]]);
  assert.equal(e.changePrices(cols[0].items, { mode: "add", amount: 10, round: "none" }), 2);
  const r = reload(e);
  assert.ok(find(r, "$159") && find(r, "$90", 1) && find(r, "$1,239") && find(r, "$99"));
  assert.equal(e.changePrices(null, { mode: "percent", amount: 10, round: "none" }), 4);
  assert.throws(() => e.changePrices(null, { mode: "add", amount: -100, round: "none" }), /err.priceNegative/);
  e.undo(); e.undo();
  assert.equal(e.canUndo(), false);
  assert.ok(find(e, "$149") && find(e, "$80", 1));
});

test("bul ve değiştir: tüm sayfalar, büyük-küçük harf, tek eşleşme", () => {
  const e = new PdfEditor(list());
  const hits = e.find("phone");
  assert.deepEqual(hits.map((h) => h.page), [0, 0, 1]);
  near(hits[0].bbox.slice(0, 1), [50]);
  assert.equal(e.find("phone", true).length, 0);
  assert.equal(e.replaceText("phone", "Telefon", false, hits[1]), 1);
  assert.ok(find(e, "Phone A") && find(e, "Telefon B"));
  assert.equal(e.replaceText("phone", "Tel"), 2);
  assert.ok(find(e, "Tel A") && find(e, "Tel C", 1));
  assert.equal(e.replaceText("yok", "x"), 0);
});

test("birden çok yazı, resim ve şekil birlikte taşınır ve silinir", () => {
  const e = new PdfEditor(list());
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 40], false);
  pix.clear(0);
  const png = pix.asPNG().slice();
  const a = e.addImage(0, png, [100, 200], [30, 30]);
  near(a, [85, 185, 115, 215]);
  e.addImage(0, png, [200, 200], [30, 30]);
  e.addShape(0, "rect", [300, 180], [340, 210], { color: [1, 0, 0], width: 2 });
  e.addShape(0, "line", [20, 200], [60, 220], { color: [0, 0, 1], width: 1 });
  e.addShape(0, "highlight", [48, 28], [100, 42], { color: [1, 1, 0], width: 1 });
  let it = e.items(0);
  assert.deepEqual(it.shapes.map((s) => s.type), ["rect", "line", "highlight"]);
  const before = it.shapes.map((s) => s.bbox);
  const t = find(e, "Phone A");
  const mv = (id) => ({ id, dx: 10, dy: 30 });
  e.moveItems(0, { texts: [mv(t.id)], images: [mv(0), mv(1)], shapes: [mv(0), mv(1), mv(2)] });
  it = reload(e).items(0);
  near(find(e, "Phone A").origin, [60, 90]);
  near(it.images[0].bbox, [95, 215, 125, 245]);
  near(it.images[1].bbox, [195, 215, 225, 245]);
  it.shapes.forEach((s, i) => near(s.bbox, before[i].map((v, k) => v + (k % 2 ? 30 : 10)), 1));
  e.deleteItems(0, { texts: [find(e, "Phone A").id], images: [0, 1], shapes: [0, 2] });
  it = e.items(0);
  assert.deepEqual([it.images.length, it.shapes.map((s) => s.type), !!find(e, "Phone A")], [0, ["line"], false]);
});

test("kapatma alttaki yazıyı dosyadan da siler", () => {
  const e = new PdfEditor(list());
  e.cover(0, [195, 45, 240, 64], [0, 0, 0]);
  const r = reload(e);
  assert.equal(find(r, "$149"), undefined);
  assert.ok(find(r, "Phone A") && find(r, "Soft"));
  assert.deepEqual(pixel(r, 210, 55), [0, 0, 0]);
});

test("sayfa sırala, sil, döndür, boş ekle, birleştir, ayır", () => {
  const e = new PdfEditor(pdf([cell(50, 200, "bir"), cell(50, 200, "iki"), cell(50, 200, "uc")]));
  const all = (x) => x.pages().map((_, i) => texts(x, i).join());
  e.arrangePages([2, 0, 1]);
  assert.deepEqual(all(e), ["uc", "bir", "iki"]);
  e.arrangePages([0, 2]);
  assert.deepEqual(all(e), ["uc", "iki"]);
  e.rotatePages([1], 90);
  assert.deepEqual(e.pages()[1], { width: 300, height: 400 });
  e.rotatePages([1], -90);
  const other = new PdfEditor(pdf([cell(50, 200, "ek"), cell(50, 200, "ek2")]));
  other.addShape(0, "highlight", [48, 90], [70, 102], { color: [1, 1, 0], width: 1 });
  assert.equal(e.insertPdf(1, other.save()), 2);
  e.insertBlank(4);
  const r = reload(e);
  assert.deepEqual(all(r), ["uc", "ek", "ek2", "iki", ""]);
  assert.equal(r.items(1).shapes.length, 1);
  r.replace(1, 0, "degisti");
  assert.deepEqual(texts(r, 1), ["degisti"]);
  assert.deepEqual(all(new PdfEditor(e.extractPages([3, 0]))), ["iki", "uc"]);
  assert.equal(e.pages().length, 5);
  assert.throws(() => e.arrangePages([]), /err.lastPage/);
  e.undo(); e.undo();
  assert.deepEqual(all(e), ["uc", "iki"]);
});

test("şifre koyma, şifreyle açma, kaldırma", () => {
  const e = new PdfEditor(list());
  e.setPassword("gizli şifrə 1");
  const bytes = e.save();
  assert.throws(() => new PdfEditor(bytes), /password.needed/);
  assert.throws(() => new PdfEditor(bytes, "yanlis"), /password.wrong/);
  assert.throws(() => new PdfEditor(e.backup()), /password.needed/);
  const o = new PdfEditor(bytes, "gizli şifrə 1");
  o.replace(0, find(o, "$149").id, "$150");
  o.undo(); o.redo();
  const again = o.save();
  assert.throws(() => new PdfEditor(again), /password.needed/); // şifre korunur
  assert.ok(find(new PdfEditor(again, "gizli şifrə 1"), "$150"));
  o.setPassword(null);
  assert.ok(find(new PdfEditor(o.save()), "$150"));
  assert.throws(() => o.setPassword("a,b"), /err.passwordChars/);
});

const table = (rows, { rotate = 0 } = {}) => {
  let s = "0 0 1 RG 1 w\n";
  rows.forEach(([a, b], i) => { s += `${i % 2 ? "0.8 1 0.8" : "1 0.8 0.8"} rg 40 ${240 - i * 20} 300 20 re f 0 g\n`; });
  for (let i = 0; i <= rows.length; i++) s += `40 ${260 - i * 20} m 340 ${260 - i * 20} l S\n`;
  for (const x of [40, 190, 340]) s += `${x} 260 m ${x} ${260 - rows.length * 20} l S\n`;
  rows.forEach(([a, b], i) => { s += cell(50, 246 - i * 20, a) + cell(200, 246 - i * 20, b); });
  return pdf([s + cell(50, 246 - rows.length * 20, "Dipnot") + cell(50, 20, "Sayfa 1")], { rotate });
};
const ROWS = [["Model", "Fiyat"], ["A", "$10"], ["B", "$20"], ["C", "$30"]];

test("tabloya satır eklenir: zemin, çizgi ve alttakiler kayar", () => {
  const e = new PdfEditor(table(ROWS));
  const y = (t) => find(e, t).origin[1];
  const was = { c: y("C"), d: y("Dipnot"), p: y("Sayfa 1") };
  e.tableRow(0, find(e, "$20").id, "insert");
  assert.equal(texts(e).filter((t) => t === "B").length, 2);
  assert.equal(texts(e).filter((t) => t === "$20").length, 2);
  near([y("C"), y("Dipnot"), y("A"), y("Sayfa 1")], [was.c + 20, was.d + 20, 74, was.p]);
  // satırlar: 40-60 başlık, 60-80 A, 80-100 B, 100-120 kopya, 120-140 C
  assert.deepEqual(pixel(e, 330, 90), pixel(e, 330, 110));
  assert.notDeepEqual(pixel(e, 330, 110), pixel(e, 330, 130));
  const blue = (x, yy) => { const c = pixel(e, x, yy); return c[2] > 200 && c[0] < 160; };
  for (const yy of [80, 100, 120, 140]) assert.ok(blue(260, yy) || blue(260, yy - 0.5), `yatay çizgi ${yy}`);
  for (const yy of [90, 110, 130]) assert.ok(blue(190, yy) || blue(189.5, yy), `dikey çizgi ${yy}`);
  const r = reload(e);
  r.replace(0, r.segments(0).filter((s) => s.text === "B")[1].id, "Yeni");
  assert.ok(find(r, "Yeni") && find(r, "B"));
  e.undo();
  assert.deepEqual(texts(e).length, 10);
});

test("tablodan satır silinir", () => {
  const e = new PdfEditor(table(ROWS));
  const c = find(e, "C").origin[1];
  e.tableRow(0, find(e, "B").id, "delete");
  assert.equal(find(e, "$20"), undefined);
  near([find(e, "C").origin[1]], [c - 20]);
  assert.deepEqual(pixel(e, 330, 110), [255, 255, 255]);
  assert.notDeepEqual(pixel(e, 330, 90), [255, 255, 255]);
});

test("çizgisiz listede ve dolu sayfada satır ekleme", () => {
  const e = new PdfEditor(list());
  e.tableRow(0, find(e, "Phone A").id, "insert");
  assert.equal(texts(e).filter((t) => t === "$1,239").length, 2);
  near(e.segments(0).filter((s) => s.text === "Phone A").map((s) => s.origin[1]).sort((a, b) => a - b), [60, 80]);
  near([find(e, "Phone B").origin[1]], [100]);
  const full = new PdfEditor(table(Array.from({ length: 12 }, (_, i) => [`R${i}`, `$${i + 10}`])));
  assert.throws(() => full.tableRow(0, find(full, "R3").id, "insert"), /err.pageFull/);
});

test("yazı tanıma katmanı: görünmez, bulunur, değiştirilince eski yazı kapanır", () => {
  // Yazıyı resme çevirip taranmış sayfa üret
  const src = new PdfEditor(pdf(["0.95 0.93 0.85 rg 0 0 400 300 re f 0 0 0.5 rg " + cell(50, 200, "Toplam", 20) + cell(200, 200, "$149", 20)]));
  const doc = new mupdf.PDFDocument();
  const im = doc.addImage(new mupdf.Image(src.render(0, 3)));
  doc.insertPage(-1, doc.addPage([0, 0, 400, 300], 0, { XObject: { Im: im } }, "q 400 0 0 300 0 0 cm /Im Do Q"));
  let e = new PdfEditor(doc.saveToBuffer("").asUint8Array().slice());
  assert.equal(e.segments(0).length, 0);
  const shot = Buffer.from(e.render(0, 1));
  const [a, b] = src.segments(0);
  const box = (s) => [s.bbox[0], s.origin[1] - 14.4, s.bbox[2], s.origin[1] + 4];
  assert.equal(e.addOcr([{ page: 0, lines: [[{ text: "Toplam", bbox: box(a) }, { text: "$149", bbox: box(b) }]] }]), 2);
  assert.ok(Buffer.from(e.render(0, 1)).equals(shot));
  e = reload(e);
  assert.deepEqual(e.segments(0).map((s) => [s.text, s.ocr]), [["Toplam", true], ["$149", true]]);
  near(e.segments(0)[1].bbox.slice(0, 1), [b.bbox[0]], 1);
  assert.equal(e.addOcr([{ page: 0, lines: [[{ text: "Toplam", bbox: box(a) }]] }]), 0); // ikinci kez eklenmez
  e.changePrices(null, { mode: "add", amount: 1, round: "none" });
  e = reload(e);
  const s = find(e, "$150");
  assert.equal(s.ocr, false);
  near(s.color, [0, 0, 0.5], 0.15);
  near(pixel(e, 195, 100).map((v) => v / 255), [0.95, 0.93, 0.85], 0.02);
});
