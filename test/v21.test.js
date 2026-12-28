import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as mupdf from "mupdf";
import { diffPage } from "../src/diff.js";
import { PdfEditor } from "../src/engine.js";
import { changePrice, onePrice, priceLike } from "../src/prices.js";
import { readXlsx, writeXlsx } from "../src/xlsx.js";

const cell = (x, y, t, z = 11) => `BT /F1 ${z} Tf ${x} ${y} Td (${t}) Tj ET\n`;
function pdf(bodies, size = [0, 0, 400, 300]) {
  const doc = new mupdf.PDFDocument();
  const res = doc.addObject({ Font: { F1: doc.addSimpleFont(new mupdf.Font("Helvetica")) } });
  for (const b of bodies) doc.insertPage(-1, doc.addPage(size, 0, res, b));
  return doc.saveToBuffer("").asUint8Array().slice();
}
const texts = (e, p = 0) => e.segments(p).map((s) => s.text);
const find = (e, t, p = 0) => e.segments(p).find((s) => s.text === t);
const reload = (e) => new PdfEditor(e.save());
const picture = (w, h, f) => {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  for (let i = 0; i < w * h; i++) px.set(f(i % w, Math.floor(i / w)), i * 3);
  return pix.asPNG().slice();
};
function shot(e, p = 0) {
  const page = e.doc.loadPage(p);
  const pix = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
  const px = pix.getPixels().slice();
  const stride = pix.getStride();
  page.destroy();
  return (x, y) => [...px.slice(y * stride + x * 3, y * stride + x * 3 + 3)];
}
const list = () => new PdfEditor(pdf([
  cell(50, 260, "Model") + cell(200, 260, "Soft") + cell(300, 260, "Premium") +
  cell(50, 240, "Phone A") + cell(200, 240, "$149") + cell(300, 240, "$1,239") +
  cell(50, 220, "Phone B") + cell(200, 220, "***") + cell(300, 220, "$99") +
  cell(50, 200, "Phone D") + cell(200, 200, "$12.50"),
  cell(50, 240, "Phone C") + cell(200, 240, "$80"),
]));

test("para birimi çevirme", () => {
  const to = (sym, amount = 1.7, round = "none") => ({ mode: "rate", amount, round, to: sym });
  assert.equal(changePrice("$100", to("₼")), "170 ₼");
  assert.equal(changePrice("$1,249", to("₺", 10)), "₺12,490");
  assert.equal(changePrice("100 USD", to("€", 0.9)), "90 €");
  assert.equal(changePrice("250 ₼", to("$", 0.588)), "$147");
  assert.equal(changePrice("12,50 ₼", to("$", 0.5)), "$6,25");
  assert.equal(changePrice("170 AZN", to("₼")), "170 AZN"); // zaten o para birimi
  assert.equal(changePrice("$149", to("₼", 1.7, "9")), "249 ₼");
  assert.equal(changePrice("1 500 руб", to("₸", 5)), "7 500 ₸");
  assert.equal(changePrice("100 zł", { mode: "add", amount: 5, round: "none" }), "105 zł");
  assert.equal(changePrice("BESTTL 100", to("$")), null);
});

test("fiyat örneğe göre yazılır", () => {
  const w = (s, v) => priceLike(onePrice(s), v);
  assert.equal(w("$1,249", 999), "$999");
  assert.equal(w("$149", 1500), "$1,500");
  assert.equal(w("$149", 149.5), "$149.50");
  assert.equal(w("1.249 TL", 2300.25), "2.300,25 TL");
  assert.equal(w("80", 95), "95");
  assert.equal(onePrice("$10 / $20"), null);
  assert.equal(onePrice("***"), null);
});

test("Excel dosyası yazılıp okunur", () => {
  const rows = [["#", "Ürün <1>", "Fiyat"], ["1-1", "A & B \"ş\"", { value: 1249.5, format: '"$"#,##0.00' }], ["1-2", null, "***"]];
  assert.deepEqual(readXlsx(writeXlsx(rows, "Liste", [8, 20, 10])), [["#", "Ürün <1>", "Fiyat"], ["1-1", "A & B \"ş\"", 1249.5], ["1-2", null, "***"]]);
  assert.throws(() => readXlsx(Buffer.from("bozuk dosya, excel değil...........")), /err.excel/);
});

const heads = { page: "Sayfa", item: "Ürün" };
const excel = (e, edit) => {
  const { cells, widths } = e.exportTable(heads);
  const rows = readXlsx(writeXlsx(cells, "x", widths));
  edit?.(rows);
  return e.compareTable(rows);
};

test("Excel'e çıkan tablo ve değişiklik olmayan dönüş", () => {
  const e = list();
  const { cells } = e.exportTable(heads);
  assert.deepEqual(cells.map((r) => r.map((c) => c?.value ?? c)), [
    ["#", "Sayfa", "Ürün", "Soft", "Premium"],
    ["1-1", "1", "Phone A", 149, 1239], ["1-2", "1", "Phone B", "***", 99], ["1-3", "1", "Phone D", 12.5, null], ["2-1", "2", "Phone C", 80, null]]);
  assert.deepEqual(excel(e), { changes: [], problems: [] });
  assert.equal(new PdfEditor(pdf([cell(50, 200, "yazi")])).exportTable(heads), null);
});

test("Excel'deki fiyatlar PDF'e yazılır; satır sırası önemli değil", () => {
  const e = list();
  const { changes, problems } = excel(e, (r) => {
    r[1][3] = 159; r[1][4] = "$1,300"; r[2][3] = 70; r[4][3] = "85";
    [r[1], r[4]] = [r[4], r[1]];
  });
  assert.deepEqual(problems, []);
  assert.deepEqual(changes.map((c) => [c.label, c.column, c.from, c.to, c.why]).sort(), [
    ["Phone A", "Premium", "$1,239", "$1,300", null], ["Phone A", "Soft", "$149", "$159", null],
    ["Phone B", "Soft", "***", "$70", null], ["Phone C", "Soft", "$80", "$85", null]]);
  assert.equal(e.setTexts(changes), 4);
  const r = reload(e);
  assert.ok(find(r, "$159") && find(r, "$1,300") && find(r, "$70") && find(r, "$85", 1) && find(r, "$99"));
  assert.throws(() => e.setTexts(changes), /err.gone/); // eski listeyle ikinci kez yazılamaz
  e.undo();
  assert.ok(find(e, "$149") && find(e, "$80", 1));
});

test("şüpheli ve eşleşmeyen Excel satırları ayrılır", () => {
  const why = (edit) => { const r = excel(list(), edit); return [r.changes.map((c) => `${c.label}:${c.why}`), r.problems.map((p) => `${p.label}:${p.why}`)]; };
  assert.deepEqual(why((r) => { r[1][3] = 1490; }), [["Phone A:big"], []]);
  assert.deepEqual(why((r) => { r[1][3] = 0; }), [["Phone A:zero"], []]);
  assert.deepEqual(why((r) => { r[1][2] = "Phone Z"; r[1][3] = 150; }), [["Phone A:label"], []]);
  assert.deepEqual(why((r) => { r.push(["", "", "Phone X", 5]); r[1][3] = null; r[3][4] = 7; }), [[], ["Phone A:empty", "Phone D:noCell", "Phone X:missing"]]);
  assert.deepEqual(why((r) => { r.push(["", "", "Phone A", 155, 1239]); r[1][3] = 150; }), [["Phone A:twice", "Phone A:twice"], []]);
  // Kod sütunu olmayan, kullanıcının kendi listesi
  assert.deepEqual(list().compareTable([["Başlık"], ["Ürün", "premium"], ["phone  a", 1300], ["Phone B", 99]]).changes.map((c) => c.to), ["$1,300"]);
  assert.equal(list().compareTable([["a", "b"], [1, 2]]), null);
});

test("aynı adlı iki ürün kodla ayrılır, kodsuzsa sorun olarak bildirilir", () => {
  const e = new PdfEditor(pdf([cell(50, 260, "Model") + cell(200, 260, "Fiyat") + cell(50, 240, "X") + cell(200, 240, "$10") + cell(50, 220, "X") + cell(200, 220, "$20")]));
  assert.deepEqual(excel(e, (r) => { r[2][3] = 25; }).changes.map((c) => [c.from, c.to, c.why]), [["$20", "$25", null]]);
  assert.deepEqual(e.compareTable([["Ürün", "Fiyat"], ["X", 25]]).problems, [{ label: "X", why: "many" }]);
});

test("değişiklik özeti: fiyat, satır ekleme, sayfa ve geri alma", () => {
  const e = list();
  assert.deepEqual(e.changes(), { texts: [], added: 0, removed: 0 });
  e.changePrices(e.priceColumns()[0].items, { mode: "add", amount: 10, round: "none" });
  assert.deepEqual(e.changes().texts, [{ page: 0, from: "$149", to: "$159" }, { page: 0, from: "$12.50", to: "$22.50" }, { page: 1, from: "$80", to: "$90" }]);
  e.arrangePages([1, 0]);
  assert.deepEqual(e.changes().texts.map((t) => t.page), [0, 1, 1]);
  e.undo(); e.undo();
  assert.deepEqual(e.changes().texts, []);
  e.tableRow(0, find(e, "Phone A").id, "insert");
  const c = e.segments(0).filter((s) => s.text === "Phone A")[1];
  e.replace(0, c.id, "Phone A2");
  assert.deepEqual(e.changes().texts.map((t) => `${t.from}>${t.to}`).sort(), ["null>$1,239", "null>$149", "null>Phone A2"]);
  e.moveText(0, find(e, "Phone D").id, 20, 60);
  assert.equal(e.changes().texts.length, 3); // taşımak yazı değişikliği değildir
  e.markSaved();
  assert.deepEqual(e.changes().texts, []);
  e.insertBlank(1);
  e.arrangePages([0, 1]);
  assert.deepEqual(e.changes(), { texts: [], added: 1, removed: 1 });
  assert.deepEqual(diffPage([], []), []);
});

function form() {
  const d = new mupdf.PDFDocument();
  const helv = d.addSimpleFont(new mupdf.Font("Helvetica"));
  d.insertPage(-1, d.addPage([0, 0, 300, 200], 0, { Font: { F1: helv } }, cell(20, 180, "Form")));
  const N = (s) => d.newName(s);
  const DA = d.newString("/Helv 12 Tf 0 0 1 rg");
  const add = (o) => d.addObject({ Type: N("Annot"), Subtype: N("Widget"), F: 4, DA, ...o });
  const all = [
    add({ FT: N("Tx"), T: d.newString("ad"), V: d.newString("Ali"), Rect: [20, 150, 200, 170] }),
    add({ FT: N("Btn"), T: d.newString("onay"), Rect: [20, 120, 34, 134], MK: { CA: d.newString("4") } }),
    add({ FT: N("Ch"), Ff: 131072, T: d.newString("sec"), Opt: [d.newString("Bir"), d.newString("İki")], Rect: [20, 80, 200, 100] }),
    add({ FT: N("Tx"), Ff: 1, T: d.newString("sabit"), V: d.newString("x"), Rect: [210, 150, 290, 170] }),
    add({ FT: N("Tx"), Ff: 4096, T: d.newString("not"), Rect: [20, 10, 120, 70] }),
  ];
  d.findPage(0).put("Annots", all);
  d.getTrailer().get("Root").put("AcroForm", { Fields: all, DR: { Font: { Helv: helv } }, DA });
  return new PdfEditor(d.saveToBuffer("").asUint8Array().slice());
}
test("form alanları doldurulur; ə ve ₼ görünür", () => {
  const e = form();
  let f = e.items(0).fields;
  assert.deepEqual(f.map((x) => [x.type, x.value, x.locked]), [["text", "Ali", false], ["check", false, false], ["choice", "", false], ["text", "x", true], ["text", "", false]]);
  assert.deepEqual(e.items(0).texts.map((t) => t.text), ["Form"]);
  e.setField(0, 0, "Şəkər 5 ₼");
  e.setField(0, 1, true);
  e.setField(0, 2, "İki");
  e.setField(0, 4, "birinci sətir çox uzundur və bölünür\nikinci");
  assert.throws(() => e.setField(0, 3, "y"), /err.fieldLocked/);
  const r = reload(e);
  f = r.items(0).fields;
  assert.deepEqual(f.map((x) => x.value), ["Şəkər 5 ₼", true, "İki", "x", "birinci sətir çox uzundur və bölünür\nikinci"]);
  // Her alanda yazı çizilmiş olmalı (mavi)
  const at = shot(r);
  const ink = ([x0, y0, x1, y1]) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (at(x, y)[0] < 128) n++; return n; };
  assert.ok(ink([60, 30, 90, 50]) > 5 && ink([20, 100, 60, 120]) > 5 && ink([20, 160, 120, 190]) > 20);
  assert.deepEqual(e.changes().texts[0], { page: 0, from: "Ali", to: "Şəkər 5 ₼", label: "ad" });
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, r.render(0, 2));
  e.setField(0, 1, false);
  assert.equal(e.items(0).fields[1].value, false);
});

test("filigran, logo ve sayfa numarası: yenisi eskisinin yerine geçer, kaldırılır", () => {
  const e = list();
  const before = Buffer.from(e.render(0, 1));
  const sum = () => { const at = shot(e); let n = 0; for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) if (at(x, y)[1] < 250) n++; return n; };
  const empty = sum();
  e.addMark({ kind: "text", text: "TASLAK ə", color: [1, 0, 0], opacity: 0.2, flat: false });
  const one = sum();
  assert.ok(one > empty + 1000);
  e.addMark({ kind: "text", text: "TASLAK ə", color: [1, 0, 0], opacity: 0.2, flat: false });
  assert.equal(sum(), one);
  e.addMark({ kind: "number", pos: "bottom-center", total: true, start: 1, skipFirst: false, size: 10 });
  e.addMark({ kind: "logo", bytes: picture(50, 50, () => [0, 0, 255]), pos: "top-right", size: 10, opacity: 1 });
  assert.deepEqual(shot(e)(400 - 24 - 20, 24 + 20), [0, 0, 255]);
  assert.deepEqual(e.marks().sort(), ["logo", "number", "text"]);
  const r = reload(e);
  assert.ok(texts(r).every((t) => !/TASLAK|1 \/ 2/.test(t)));
  assert.equal(r.priceColumns()[0].items.length, 3);
  // Üstündeki yazılar hâlâ düzenlenir ve işaretler kalır
  r.replace(0, find(r, "$149").id, "$150");
  assert.ok(find(r, "$150"));
  assert.deepEqual(r.marks().sort(), ["logo", "number", "text"]);
  r.removeMarks();
  assert.deepEqual(r.marks(), []);
  e.removeMarks();
  assert.ok(Buffer.from(e.render(0, 1)).equals(before));
  assert.equal(e.removeMarks(), 0);
  assert.throws(() => e.addMark({ kind: "text", text: "漢", color: [0, 0, 0], opacity: 1, flat: true }), /err.font/);
});

test("işaret ve yazı tanıma, değiştirilmiş yazının yazı tipine dokunmaz", () => {
  const word = { text: "Taranan", bbox: [50, 20, 95, 32] };
  const steps = {
    önce: (e) => { e.replace(0, find(e, "$149").id, "$165 ə"); e.addMark({ kind: "text", text: "TASLAK 9", color: [1, 0, 0], opacity: 0.2, flat: true }); e.addOcr([{ page: 0, lines: [[word]] }]); },
    sonra: (e) => { e.addOcr([{ page: 0, lines: [[word]] }]); e.addMark({ kind: "text", text: "TASLAK 9", color: [1, 0, 0], opacity: 0.2, flat: true }); e.replace(0, find(e, "$149").id, "$165 ə"); },
  };
  for (const [name, run] of Object.entries(steps)) {
    const e = list();
    run(e);
    for (const x of [e, reload(e)]) {
      assert.equal(find(x, "$165 ə")?.ocr, false, name);
      assert.equal(find(x, "Taranan")?.ocr, true, name);
      assert.ok(!texts(x).some((t) => t.includes("TASLAK")), name);
    }
    const [a, b] = [e, reload(e)].map((x) => Buffer.from(x.render(0, 1)));
    assert.ok(a.equals(b), name); // kaydederken yazı tipleri küçültülür; görüntü aynı kalmalı
    assert.ok(e.save().length < 150000, name);
  }
});

test("küçültme: dosya küçülür, görüntü ve yazılar kalır", async () => {
  const doc = new mupdf.PDFDocument();
  const noisy = picture(1600, 1200, (x, y) => [(x * 7 + y * 13) % 256, (x / 7) % 256, (y / 5) % 256]);
  const im = doc.addImage(new mupdf.Image(noisy));
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  doc.insertPage(-1, doc.addPage([0, 0, 400, 300], 0, { XObject: { Im: im }, Font: { F1: font } }, `q 200 0 0 150 100 50 cm /Im Do Q ${cell(50, 260, "$149")}`));
  const e = new PdfEditor(doc.saveToBuffer("").asUint8Array().slice());
  const bytes = await e.shrink("medium");
  assert.ok(bytes.length < e.save().length / 5, `${bytes.length}`);
  const small = new PdfEditor(bytes);
  assert.ok(find(small, "$149"));
  assert.equal(small.items(0).images.length, 1);
  const [a, b] = [shot(e)(200, 180), shot(small)(200, 180)];
  a.forEach((v, i) => assert.ok(i === 0 || Math.abs(v - b[i]) < 25, `${a} ${b}`));
  assert.equal(e.canUndo(), false);
});

test("saydam imza resmi zemini örtmez, küçültmede saydam kalır", async () => {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 200, 100], true);
  const px = pix.getPixels();
  for (let i = 0; i < 20000; i++) px.set(i % 200 < 100 ? [0, 0, 200, 255] : [0, 0, 0, 0], i * 4);
  const e = new PdfEditor(pdf(["1 1 0 rg 0 0 400 300 re f"]));
  e.addImage(0, pix.asPNG().slice(), [200, 150], [100, 50]);
  const check = (x) => { assert.ok(shot(x)(170, 150)[2] > 150); assert.deepEqual(shot(x)(230, 150), [255, 255, 0]); };
  check(e);
  check(new PdfEditor(await e.shrink("small")));
});

test("resimlerden PDF yapılır", () => {
  const e = PdfEditor.fromImages([picture(80, 40, () => [255, 0, 0]), picture(40, 80, () => [0, 255, 0])]);
  assert.deepEqual(e.pages(), [{ width: 842, height: 595 }, { width: 595, height: 842 }]);
  assert.deepEqual(shot(e)(421, 297), [255, 0, 0]);
  assert.deepEqual(shot(e, 1)(297, 421), [0, 255, 0]);
  assert.throws(() => PdfEditor.fromImages([Buffer.from("resim değil")]), /err.imageRead/);
  const jpeg = e.render(0, 1, 0, true);
  assert.deepEqual([jpeg[0], jpeg[1]], [0xff, 0xd8]);
});

test("yeni dillerin harfleri PDF'e yazılır ve geri okunur", () => {
  const lines = ["Цена телефона", "Ціна їжі та ґанку, Єва", "Бағасы төмен, қолданыңыз әрі үнемдеңіз һ", "żółta łódź, świeży miód", "Größe für Händler", "¿Año? garçon, più, não"];
  const e = new PdfEditor(pdf([""]));
  lines.forEach((t, i) => e.addText(0, 20, 20 + i * 12, t));
  const saved = new PdfEditor(e.save()).segments(0).map((s) => s.text);
  for (const t of lines) assert.ok(saved.includes(t), t);
});
