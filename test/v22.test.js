import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditor } from "../src/engine.js";
import { Backup } from "../src/backup.js";
import { findFonts, fontBytes } from "../src/fonts.js";
import { latest, newer } from "../src/update.js";

const png = (w, h, f) => {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(f(x / w, y / h), (y * w + x) * 3);
  return pix.asPNG().slice();
};
const WHITE = [255, 255, 255];
/** İçi beyaz halka: mühür */
const RING = png(160, 160, (x, y) => (Math.hypot(x - 0.5, y - 0.5) > 0.4 ? [30, 60, 220] : WHITE));
const RED = png(20, 20, () => [255, 0, 0]);
const BLUE = png(20, 20, () => [0, 0, 255]);
const open = (doc) => new PdfEditor(doc.saveToBuffer("").asUint8Array().slice());
const reload = (e) => new PdfEditor(e.save());
function at(e, x, y) {
  const p = e.doc.loadPage(0);
  const pix = p.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
  const o = Math.floor(y) * pix.getStride() + Math.floor(x) * 3;
  const [r, g, b] = pix.getPixels().slice(o, o + 3);
  p.destroy();
  return r > 200 && g > 200 && b > 200 ? "white" : r > 200 && b < 90 ? "red" : b > 180 && r < 90 ? "blue" : r < 60 && g < 60 && b < 60 ? "black" : `${[r, g, b]}`;
}
function blank(body = "", res = {}) {
  const doc = new mupdf.PDFDocument();
  doc.insertPage(-1, doc.addPage([0, 0, 400, 300], 0, typeof res === "function" ? res(doc) : res, body));
  return open(doc);
}
const font = (name, style = {}) => { const [f] = findFonts(name, style); return new mupdf.Font(f.psName, fontBytes(f.file), f.subfont); };
const hex = (f, text) => [...text].map((c) => f.encodeCharacter(c.codePointAt(0)).toString(16).padStart(4, "0")).join("");
/** Yazıları resme çevirip taranmış sayfa yapar; layer: tarayıcının görünmez yazısının yazı tipi */
function scanned(rows, layer = null) {
  const doc = new mupdf.PDFDocument();
  const F = {};
  const ops = rows.map(([f, text, size, y], i) => { F[`F${i}`] = doc.addFont(f); return `BT 0.15 g /F${i} ${size} Tf 50 ${y} Td <${hex(f, text)}> Tj ET`; });
  doc.insertPage(-1, doc.addPage([0, 0, 400, 300], 0, { Font: F }, ops.join("\n")));
  const shot = open(doc).render(0, 200 / 72);
  const out = new mupdf.PDFDocument();
  const res = { XObject: { Im: out.addImage(new mupdf.Image(shot)) } };
  let body = "q 400 0 0 300 0 0 cm /Im Do Q\n";
  if (layer) {
    res.Font = { L: out.addFont(layer) };
    body += rows.map(([, text, size, y]) => `BT 3 Tr /L ${size} Tf 50 ${y} Td <${hex(layer, text)}> Tj ET`).join("\n");
  }
  out.insertPage(-1, out.addPage([0, 0, 400, 300], 0, res, body));
  return open(out);
}
const boxOf = ([f, text, size, y]) => {
  const w = [...text].reduce((n, c) => n + f.advanceGlyph(f.encodeCharacter(c.codePointAt(0))), 0) * size;
  return { text, bbox: [50.5, 300 - y - size * 0.72, 49.5 + w, 300 - y + (/[gjpqy]/.test(text) ? size * 0.2 : 0)] };
};

test("Mac'teki dosya sırasında düz Arial yerine kalın italik seçilmez", { skip: process.platform !== "win32" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdfed-"));
  try {
    fs.mkdirSync(path.join(dir, "Fonts"));
    const names = { arialbi: "Arial Bold Italic", arialbd: "Arial Bold", ariali: "Arial Italic", arial: "Arial", timesbi: "Times New Roman Bold Italic", times: "Times New Roman" };
    for (const [from, to] of Object.entries(names)) fs.copyFileSync(`C:/Windows/Fonts/${from}.ttf`, path.join(dir, "Fonts", `${to}.ttf`));
    const code = `const { findFonts } = await import(${JSON.stringify(new URL("../src/fonts.js", import.meta.url).href)});
      console.log(["Arial", "Times New Roman"].map((n) => findFonts(n, {})[0].psName).join());`;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, WINDIR: dir, LOCALAPPDATA: dir } });
    assert.equal(String(out).trim(), "ArialMT,TimesNewRomanPSMT");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("taranmış yazının yazı tipi, kalınlığı ve boyu görüntüden bulunur", () => {
  const rows = [
    [font("Arial"), "Director of the company", 12, 250], [font("Arial", { bold: true }), "Total amount payable", 11, 200],
    [font("Times New Roman"), "The quick brown fox jumps", 12, 150], [font("Arial", { italic: true }), "Payment within ten days", 12, 100],
  ];
  let e = scanned(rows);
  assert.equal(e.addOcr([{ page: 0, lines: rows.map((r) => [boxOf(r)]) }]), 4);
  const check = (list) => list.forEach((s, i) => assert.ok(Math.abs(s.size - rows[i][2]) < 0.45, `${s.text} ${s.size}`));
  const seen = e.items(0).texts;
  check(seen);
  assert.deepEqual(seen.map((s) => [s.bold, s.italic]), [[false, false], [true, false], [false, false], [false, true]]);
  for (let i = 0; i < 4; i++) { const s = e.segments(0).find((x) => x.ocr); e.replace(0, s.id, `${s.text} yeni`, { size: s.size, bold: s.bold }); }
  e = reload(e);
  const now = e.segments(0).sort((a, b) => a.bbox[1] - b.bbox[1]);
  check(now);
  assert.deepEqual(now.map((s) => s.font.replace(/^[A-Z]{6}\+/, "")), ["ArialMT", "Arial-BoldMT", "TimesNewRomanPSMT", "Arial-ItalicMT"]);
});

test("tarayıcının kendi görünmez yazısı: biçimi görüntüden gelir, eski yazı altta kalmaz", () => {
  const row = [font("Arial"), "Director of the company", 12, 150];
  const e = scanned([row], font("Arial", { bold: true, italic: true }));
  const [s] = e.items(0).texts;
  assert.deepEqual([s.text.replace(/\s/g, " "), s.ocr, s.bold, s.italic], ["Director of the company", true, false, false]);
  assert.equal(e.addOcr([{ page: 0, lines: [[boxOf(row)]] }]), 0); // ikinci kez eklenmez
  e.replace(0, s.id, "X");
  const [now] = e.segments(0);
  assert.equal(now.font, "ArialMT");
  // Eski yazının olduğu yer boş
  for (let x = 75; x < 170; x += 1) assert.equal(at(e, x, 147), "white", `${x}`);
});

test("mühür imzayı ve yazıyı kapatmaz; mürekkep görünümü açılıp kapanır", () => {
  let e = blank("0 g 100 100 100 100 re f"); // siyah kare: ekranda 100-200, 100-200
  const box = e.addImage(0, RING, [150, 150], [90, 90], true);
  e = reload(e);
  assert.equal(e.items(0).images[0].ink, true);
  assert.equal(at(e, 150, 150), "black"); // mührün beyaz içi
  e.placeImage(0, 0, box.map((v, i) => v + (i % 2 ? 0 : 60)));
  assert.equal(at(e, 190, 150), "black");
  assert.equal(at(e, 230, 150), "white");
  assert.equal(at(e, 253, 150), "blue");
  e.setInk(0, 0, false);
  assert.equal(e.items(0).images[0].ink, false);
  assert.equal(at(e, 190, 150), "white");
  e.setInk(0, 0, true);
  assert.equal(at(e, 190, 150), "black");
  e.undo();
  assert.equal(at(e, 190, 150), "white");
  assert.equal(blank().addImage(0, RING, [150, 150], [90, 90]) && true, true);
});

const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.2, `${a} ≠ ${b}`));
const images = (doc) => ({ XObject: { R: doc.addImage(new mupdf.Image(RED)), B: doc.addImage(new mupdf.Image(BLUE)), S: doc.addImage(new mupdf.Image(png(8, 8, () => [240, 240, 240]))) } });
const layouts = {
  "düz": ["q 60 0 0 60 100 100 cm /R Do Q q 60 0 0 60 130 130 cm /B Do Q"],
  "bloksuz": ["q 60 0 0 60 100 100 cm /R Do Q 60 0 0 60 130 130 cm /B Do"],
  "taranmış sayfa": ["q 400 0 0 300 0 0 cm /S Do Q q 60 0 0 60 100 100 cm /R Do Q q 60 0 0 60 130 130 cm /B Do Q"],
  "iç içe ve ölçekli": ["q 2 0 0 2 10 10 cm q 200 0 0 150 -5 -5 cm /S Do Q q 30 0 0 30 45 45 cm /R Do Q q 30 0 0 30 60 60 cm /B Do Q Q"],
  "beyaz zemin": ["1 1 1 rg 0 0 400 300 re f q 60 0 0 60 100 100 cm /R Do Q q 60 0 0 60 130 130 cm /B Do Q"],
  "kırpılmış": ["q 0 0 400 300 re W n q 60 0 0 60 100 100 cm /R Do Q q 130 130 60 60 re W n q 80 0 0 80 130 130 cm /B Do Q Q Q"],
};
for (const [name, [body]] of Object.entries(layouts)) test(`öne getir, arkaya gönder: ${name}`, () => {
  let e = blank(body, images);
  const find = (c) => e.items(0).images.find((m) => m.bbox[2] - m.bbox[0] < 100 && (m.bbox[0] < 115) === (c === "red"));
  const both = ["red", "blue"].map((c) => find(c).bbox);
  const mid = [(both[1][0] + both[0][2]) / 2, (both[1][3] + both[0][1]) / 2];
  assert.equal(at(e, ...mid), "blue");
  const same = () => ["red", "blue"].forEach((c, i) => near(find(c).bbox, both[i]));
  e.orderImage(0, find("red").id, true);
  e = reload(e);
  assert.equal(at(e, ...mid), "red");
  same();
  e.orderImage(0, find("red").id, false);
  assert.equal(at(e, ...mid), "blue");
  same();
  e.orderImage(0, find("blue").id, false);
  e = reload(e);
  assert.equal(at(e, ...mid), "red");
  same();
  e.undo();
});

test("öne getirilen mühür mürekkep görünümünü korur", () => {
  const e = blank("0 g 100 100 100 100 re f");
  e.addImage(0, RING, [150, 150], [90, 90], true);
  e.orderImage(0, 0, false);
  assert.equal(at(e, 150, 150), "black");
  e.orderImage(0, 0, true);
  assert.equal(at(e, 150, 150), "black");
  assert.equal(e.items(0).images[0].ink, true);
});

test("her sekmenin yedeği ayrı tutulur, eski tek yedek de bulunur", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdfed-"));
  try {
    const list = ["backup", "backup-abc-1", "backup-abc-2"].map((name) => new Backup(dir, 0, name));
    list.forEach((b, i) => b.schedule({ file: `${i}.pdf`, fresh: false }, () => new Uint8Array([i])));
    await new Promise((done) => setTimeout(done, 60));
    fs.writeFileSync(path.join(dir, "backup-bozuk-9.json"), "{");
    fs.writeFileSync(path.join(dir, "settings.json"), "{}");
    assert.deepEqual(Backup.list(dir).map((b) => b.name).sort(), ["backup", "backup-abc-1", "backup-abc-2"]);
    assert.deepEqual([...list[2].read()], [2]);
    list[1].drop();
    assert.deepEqual(Backup.list(dir).map((b) => b.file).sort(), ["0.pdf", "2.pdf"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("yeni sürüm yalnızca numarası büyükse bildirilir", async () => {
  assert.deepEqual([["2.10.0", "2.9.1"], ["2.2.0", "2.2.0"], ["2.1.9", "2.2.0"], ["3.0.0", "2.9.9"]].map(([a, b]) => newer(a, b)), [true, false, false, true]);
  const answer = (tag) => async () => ({ ok: true, json: async () => ({ tag_name: tag }) });
  assert.equal(await latest(answer("v2.3.0"), "2.2.0"), "2.3.0");
  assert.equal(await latest(answer("v2.2.0"), "2.2.0"), null);
  assert.equal(await latest(answer("<b>"), "2.2.0"), null);
  assert.equal(await latest(async () => ({ ok: false }), "2.2.0"), null);
  assert.equal(await latest(async () => { throw new Error("internet yok"); }, "2.2.0"), null);
});
