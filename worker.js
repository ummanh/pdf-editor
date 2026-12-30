// PDF motoru ekranı dondurmasın diye ayrı iş parçacığında çalışır. İleti: {id, name, args} → {id, ok} | {id, error}
import "./buffer.js";
import * as mupdf from "./mupdf/mupdf.js";
import { PdfEditor } from "./src/engine.js";
import { UserError } from "./src/errors.js";
import { loadFonts } from "./src/fonts.js";
import { readXlsx, writeXlsx } from "./src/xlsx.js";

PdfEditor.undoBytes = 60e6; // telefonun belleği azdır

let editor = null;
let dirty = false;
let fonts = null;

/** Yazı tipleri inemediyse (bağlantı koptu) sonraki işlemde yeniden denenir. */
const ready = () => (fonts ??= loadFonts().catch((e) => { fonts = null; throw e; }));

const state = () => ({ dirty, canUndo: editor.canUndo(), canRedo: editor.canRedo(), password: !!editor.password });
const progress = (ratio) => postMessage({ progress: ratio });

const change = (name, withPages = false) => async (...args) => {
  await ready();
  const result = editor[name](...args);
  if (result !== 0) dirty = true; // 0: değişecek bir şey yoktu
  return { ...state(), result, ...(withPages && { pages: editor.pages() }) };
};

function use(next, isDirty) {
  editor?.doc.destroy();
  editor = next;
  dirty = isDirty;
  ready().catch(() => {});
  return { ...state(), pages: editor.pages() };
}

/** Sayfanın clip (punto) bölümünün RGBA görüntüsü */
function pixels(index, scale, [x0, y0, x1, y1]) {
  const box = [Math.floor(x0 * scale), Math.floor(y0 * scale), Math.ceil(x1 * scale), Math.ceil(y1 * scale)];
  const page = editor.doc.loadPage(index);
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, box, true);
  try {
    pix.clear(255);
    const dev = new mupdf.DrawDevice([scale, 0, 0, scale, 0, 0], pix);
    page.run(dev, mupdf.Matrix.identity);
    dev.close();
    dev.destroy();
    const data = pix.getPixels().slice();
    for (let i = 3; i < data.length; i += 4) data[i] = 255; // çizimde 254'e düşen saydamlık
    return { width: pix.getWidth(), height: pix.getHeight(), box: box.map((v) => v / scale), data: data.buffer };
  } finally {
    pix.destroy();
    page.destroy();
  }
}

const handlers = {
  open(bytes, password, restored = false) {
    return use(new PdfEditor(bytes, password), restored);
  },
  fromImages: (list) => use(PdfEditor.fromImages(list), true),
  close() { editor?.doc.destroy(); editor = null; dirty = false; },
  pixels,
  items: (page) => editor.items(page),
  save: () => editor.save(),
  extractPages: (list) => editor.extractPages(list),
  image: (page, scale, jpeg) => editor.render(page, scale, 0, jpeg),
  ocrImage: (page, scale) => editor.ocrImage(page, scale),
  /** Küçülmüyorsa null */
  async shrink(level) {
    const from = editor.save().length;
    const bytes = await editor.shrink(level, progress);
    return bytes.length > from * 0.97 ? null : { from, bytes };
  },
  /** Fiyat yoksa null */
  excelOut(heads, name) {
    const table = editor.exportTable(heads);
    return table && { bytes: writeXlsx(table.cells, name, table.widths), count: table.cells.length - 1 };
  },
  excelIn(bytes) {
    const found = editor.compareTable(readXlsx(bytes));
    if (!found) throw new UserError("err.excelMatch");
    return found;
  },
  saved() { editor.markSaved(); dirty = false; return state(); },
  backup: () => editor.backup(),
  ...Object.fromEntries(["find", "priceColumns", "previewPrices", "changes", "marks"].map((name) => [name, (...args) => editor[name](...args)])),
  ...Object.fromEntries(["replace", "addText", "placeImage", "replaceImage", "addImage", "orderImage", "setInk", "addShape", "moveItems", "deleteItems", "cover", "tableRow",
    "replaceText", "changePrices", "setPassword", "setTexts", "setField", "addMark", "removeMarks", "addOcr"].map((name) => [name, change(name)])),
  ...Object.fromEntries(["arrangePages", "rotatePages", "insertBlank", "insertPdf", "undo", "redo"].map((name) => [name, change(name, true)])),
};

let queue = Promise.resolve();
onmessage = ({ data: { id, name, args } }) => {
  queue = queue.then(async () => {
    try {
      const ok = await handlers[name](...args);
      postMessage({ id, ok }, [ok?.data, ok?.buffer].filter((b) => b instanceof ArrayBuffer));
    } catch (e) {
      console.error(e);
      postMessage({ id, error: e instanceof UserError ? { key: e.key, params: e.params } : { message: String(e?.message ?? e) } });
    }
  });
};
postMessage({ ready: true });
