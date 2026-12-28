import test from "node:test";
import assert from "node:assert/strict";
import * as mupdf from "mupdf";
import { PdfEditor } from "../src/engine.js";
import { normalizeName, pickFonts } from "../src/fontnames.js";

const cell = (x, y, t) => `BT /F1 11 Tf ${x} ${y} Td (${t}) Tj ET\n`;
function sample(rotate = 0) {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  const res = doc.addObject({ Font: { F1: font } });
  const body = "0.8 1 0.8 rg 40 80 300 80 re f 0 g\n" +
    cell(50, 140, "Phone A") + cell(200, 140, "$149") + cell(300, 140, "$239") +
    cell(50, 127, "Phone B") + cell(200, 127, "$99") + cell(300, 127, "$209");
  doc.insertPage(-1, doc.addPage([0, 0, 400, 200], rotate, res, body));
  return doc.saveToBuffer("").asUint8Array().slice();
}
const texts = (e) => e.segments(0).map((s) => s.text).sort();
const find = (e, t) => e.segments(0).find((s) => s.text === t);

for (const rotate of [0, 90, 180, 270]) {
  test(`yalnızca seçilen fiyat değişir (dönüş ${rotate})`, () => {
    const e = new PdfEditor(sample(rotate));
    const before = texts(e);
    const old = find(e, "$149");
    e.replace(0, old.id, "$159");
    const saved = new PdfEditor(e.save());
    assert.deepEqual(texts(saved), before.map((t) => (t === "$149" ? "$159" : t)).sort());
    const now = find(saved, "$159");
    assert.ok(Math.hypot(now.origin[0] - old.origin[0], now.origin[1] - old.origin[1]) < 0.5);
    assert.ok(Math.abs(now.dir[0] - old.dir[0]) < 0.01 && Math.abs(now.size - 11) < 0.1);
  });
}

test("düz yazı tipi yanlış işaretlenmiş olsa da benzeri düz seçilir", () => {
  const index = new Map(["arial", "timesnewroman", "couriernew"].map((n) => [n, { file: n }]));
  const first = (name, style = {}) => pickFonts(index, name, style)[0].file;
  assert.equal(first("ABCDEF+Calibri", { serif: true }), "arial");
  assert.equal(first("Carlito", { serif: true }), "arial"); // telefon sürümünün Calibri benzeri
  assert.equal(first("MSSansSerif", { serif: true }), "arial");
  assert.equal(first("Georgia", { serif: true }), "timesnewroman");
  assert.equal(first("TimesNewRomanPSMT"), "timesnewroman");
});

test("geri al ve yinele", () => {
  const e = new PdfEditor(sample());
  const before = texts(e);
  e.replace(0, find(e, "$99").id, "$89");
  e.replace(0, find(e, "$209").id, "");
  assert.equal(texts(e).length, before.length - 1);
  e.undo(); e.undo();
  assert.deepEqual(texts(e), before);
  assert.equal(e.canUndo(), false);
  e.redo();
  assert.ok(find(e, "$89"));
  e.replace(0, find(e, "$89").id, "$79");
  assert.ok(find(e, "$79"));
});

test("Türkçe metin ekleme, renk ve kalın", () => {
  const e = new PdfEditor(sample());
  e.addText(0, 50, 180, "İndirimli fiyat şğıöçü €", { color: [1, 0, 0], bold: true });
  const s = find(new PdfEditor(e.save()), "İndirimli fiyat şğıöçü €");
  assert.deepEqual(s.color.map(Math.round), [1, 0, 0]);
  assert.equal(s.bold, true);
  assert.match(s.font, /Calibri|Arial/);
});

test("hata olursa belge değişmeden kalır", () => {
  const e = new PdfEditor(sample());
  const before = texts(e);
  assert.throws(() => e.replace(0, find(e, "$149").id, "\u{10FFFD}"), /err.font/);
  assert.deepEqual(texts(e), before);
  assert.equal(e.canUndo(), false);
});

test("PDF olmayan dosya reddedilir", () => {
  assert.throws(() => new PdfEditor(Buffer.from("merhaba")));
});

test("yazı tipi adları eşleşir", () => {
  assert.equal(normalizeName("ABCDEE+Calibri,Bold"), normalizeName("Calibri-Bold"));
  assert.equal(normalizeName("TimesNewRoman,Bold"), normalizeName("TimesNewRomanPS-BoldMT"));
  assert.equal(normalizeName("Arial"), normalizeName("ArialMT"));
});
