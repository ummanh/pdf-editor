import test from "node:test";
import assert from "node:assert/strict";
import * as mupdf from "mupdf";
import { PdfEditor } from "../src/engine.js";
import { parseOps } from "../src/content.js";

function png(w, h, [r, g, b]) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  for (let i = 0; i < px.length; i += 3) { px[i] = r; px[i + 1] = g; px[i + 2] = b; }
  return pix.asPNG().slice();
}
const RED = png(20, 20, [255, 0, 0]);
const BLUE = png(40, 20, [0, 0, 255]);

/** body(name) içerik akışını üretir; F1 bir form, Im resim. */
function make(body, { rotate = 0, form } = {}) {
  const doc = new mupdf.PDFDocument();
  const im = doc.addImage(new mupdf.Image(RED));
  const x = { Im: im };
  if (form) x.Fm = doc.addStream(form, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 100], Resources: { XObject: { Im: im } } });
  doc.insertPage(-1, doc.addPage([0, 0, 400, 300], rotate, doc.addObject({ XObject: x }), body));
  return new PdfEditor(doc.saveToBuffer("").asUint8Array().slice());
}
function pixel(e, x, y) {
  const p = e.doc.loadPage(0);
  const pix = p.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
  const o = Math.floor(y) * pix.getStride() + Math.floor(x) * 3;
  const c = [...pix.getPixels().slice(o, o + 3)];
  p.destroy();
  return c[0] > 200 && c[1] < 60 ? "red" : c[2] > 200 && c[0] < 60 ? "blue" : c[1] > 200 && c[0] < 60 ? "green" : "white";
}
const mid = ([a, b, c, d]) => [(a + c) / 2, (b + d) / 2];
const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.2, `${a} ≠ ${b}`));
const reload = (e) => new PdfEditor(e.save());
const shift = ([a, b, c, d], x, y) => [a + x, b + y, c + x, d + y];

const cases = {
  "düz": ["q 50 0 0 50 40 200 cm /Im Do Q"],
  "q bloksuz": ["50 0 0 50 40 200 cm /Im Do"],
  "Word kırpması": ["q 40 200 50 50 re W* n q 50 0 0 50 40 200 cm /Im Do Q Q"],
  "ortak kırpma alanı": ["q 40 200 60 60 re W n 0 1 0 rg 95 200 2 2 re f q 50 0 0 50 40 200 cm /Im Do Q Q"],
  "ters eksen": ["q 1 0 0 -1 0 300 cm q 50 0 0 -50 40 100 cm /Im Do Q Q"],
  "form içinde": ["q 1 0 0 1 40 200 cm /Fm Do Q", { form: "q 50 0 0 50 0 0 cm /Im Do Q" }],
  "karışık form içinde": ["q 1 0 0 1 40 200 cm /Fm Do Q", { form: "0 1 0 rg 60 60 5 5 re f q 50 0 0 50 0 0 cm /Im Do Q" }],
  "sayfa 90° dönük": ["q 50 0 0 50 40 200 cm /Im Do Q", { rotate: 90 }],
  "gömülü (inline) resim": ["q 50 0 0 50 40 200 cm BI /W 1 /H 1 /CS /RGB /BPC 8 /F /AHx ID ff0000> EI Q"],
};
for (const [name, args] of Object.entries(cases)) {
  test(`resim taşınır, boyutlanır, değişir, silinir: ${name}`, () => {
    let e = make(...args);
    const old = e.items(0).images[0].bbox;
    assert.equal(pixel(e, ...mid(old)), "red");
    const to = args[1]?.rotate ? shift(old, -100, 60) : shift(old, 120, 60);
    e.placeImage(0, 0, to);
    e = reload(e);
    near(e.items(0).images[0].bbox, to);
    assert.equal(pixel(e, ...mid(to)), "red");
    assert.equal(pixel(e, to[2] - 2, to[3] - 2), "red");
    assert.equal(pixel(e, ...mid(old)), "white");
    const big = [to[0], to[1], to[0] + 80, to[1] + 80];
    e.placeImage(0, 0, big);
    near(e.items(0).images[0].bbox, big);
    e.replaceImage(0, 0, BLUE); // 2:1 oran, kare kutuya sığdırılır
    e = reload(e);
    near(e.items(0).images[0].bbox, [big[0], big[1] + 20, big[2], big[3] - 20]);
    assert.equal(pixel(e, ...mid(big)), "blue");
    e.deleteImage(0, 0);
    assert.equal(e.items(0).images.length, 0);
    e.undo();
    assert.equal(pixel(e, ...mid(big)), "blue");
  });
}

test("çizim sırası korunur: resmin üstündeki şekil üstte kalır", () => {
  const e = make("q 50 0 0 50 40 200 cm /Im Do Q 0 1 0 rg 100 180 40 40 re f");
  e.placeImage(0, 0, shift(e.items(0).images[0].bbox, 50, 10));
  assert.equal(pixel(e, 115, 90), "green");
  assert.equal(pixel(e, 95, 75), "red");
});

test("kırpılmış resim kırpmasıyla birlikte taşınır", () => {
  const e = make("q 50 210 20 20 re W n 50 0 0 50 40 200 cm /Im Do Q");
  near(e.items(0).images[0].bbox, [50, 70, 70, 90]);
  e.placeImage(0, 0, [150, 70, 170, 90]);
  near(e.items(0).images[0].bbox, [150, 70, 170, 90]);
  assert.equal(pixel(e, 160, 80), "red");
  assert.equal(pixel(e, 145, 80), "white");
});

test("aynı formun iki kullanımından yalnızca biri değişir", () => {
  const e = make("q 1 0 0 1 40 200 cm /Fm Do Q q 1 0 0 1 200 200 cm /Fm Do Q", { form: "q 50 0 0 50 0 0 cm /Im Do Q" });
  e.replaceImage(0, 0, BLUE);
  assert.equal(pixel(e, 65, 75), "blue");
  assert.equal(pixel(e, 225, 75), "red");
});

test("okunamayan resim reddedilir, belge değişmez", () => {
  const e = make("q 50 0 0 50 40 200 cm /Im Do Q");
  assert.throws(() => e.replaceImage(0, 0, Buffer.from("x")), /err.imageRead/);
  assert.equal(pixel(e, 65, 75), "red");
  assert.equal(e.canUndo(), false);
});

test("içerik ayrıştırıcı: iç içe parantez, yorum, sözlük", () => {
  const ops = parseOps("(a\\)(b) Do) Tj % Do\n/P <</A(x)>> BDC [(q)-3<41>] TJ EMC");
  assert.deepEqual(ops.map((o) => o.op), ["Tj", "BDC", "TJ", "EMC"]);
});

test("yazı taşınınca harf aralıkları ve yazı tipi korunur", () => {
  const doc = new mupdf.PDFDocument();
  const f = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  doc.insertPage(-1, doc.addPage([0, 0, 400, 200], 0, doc.addObject({ Font: { F1: f } }),
    "BT /F1 11 Tf 2 Tc 50 140 Td (Fiyat 149) Tj ET"));
  let e = new PdfEditor(doc.saveToBuffer("").asUint8Array().slice());
  const a = e.items(0).texts[0];
  e.moveText(0, 0, 30, 25);
  e = reload(e);
  const b = e.items(0).texts[0];
  assert.equal(e.items(0).texts.length, 1);
  assert.equal(b.text, a.text);
  near(b.origin, [a.origin[0] + 30, a.origin[1] + 25]);
  a.along.forEach((v, i) => assert.ok(Math.abs(v - b.along[i]) < 0.1));
});

/** Bilgisayarda kurulu olmayan, belgeye gömülü yazı tipiyle iki satır */
function embeddedFont() {
  const doc = new mupdf.PDFDocument();
  const font = new mupdf.Font("YokBoyleFont", "C:/Windows/Fonts/comic.ttf");
  const f = doc.addFont(font);
  const cid = f.get("DescendantFonts").get(0);
  f.put("BaseFont", doc.newName("YokBoyleFont"));
  cid.put("BaseFont", doc.newName("YokBoyleFont"));
  cid.get("FontDescriptor").put("FontName", doc.newName("YokBoyleFont"));
  const hex = (s) => [...s].map((c) => font.encodeCharacter(c).toString(16).padStart(4, "0")).join("");
  doc.insertPage(-1, doc.addPage([0, 0, 400, 200], 0, doc.addObject({ Font: { F1: f } }), `BT /F1 20 Tf 50 140 Td <${hex("Selam")}> Tj 0 -110 Td <${hex("mesela")}> Tj ET`));
  return new PdfEditor(doc.saveToBuffer("").asUint8Array().slice());
}

test("gömülü yazı tipiyle art arda değişen yazıların hepsi okunur kalır", () => {
  const e = embeddedFont();
  e.replaceText("Selam", "Sam", true);
  e.replaceText("mesela", "elle", true);
  assert.deepEqual(reload(e).items(0).texts.map((x) => x.text).sort(), ["Sam", "elle"]);
});

test("bilgisayarda olmayan gömülü yazı tipi taşınırken kullanılmaya devam eder", () => {
  let e = embeddedFont();
  const shot = (ed, x, y) => {
    const p = ed.doc.loadPage(0);
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [x, y, x + 80, y + 40], false);
    pix.clear(255);
    p.run(new mupdf.DrawDevice(mupdf.Matrix.identity, pix), mupdf.Matrix.identity);
    p.destroy();
    return Buffer.from(pix.getPixels());
  };
  assert.match(e.items(0).texts[0].font, /YokBoyleFont/);
  const before = shot(e, 45, 35);
  e.moveText(0, 0, 100, 50);
  e = reload(e);
  assert.ok(before.equals(shot(e, 145, 85)));
});
