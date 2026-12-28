// PDF motoru ekranı dondurmasın diye ayrı iş parçacığında çalışır. İleti: {id, name, args} → {id, ok} | {id, error}
import "./buffer.js";
import * as mupdf from "./mupdf/mupdf.js";
import { PdfEditor } from "./src/engine.js";
import { UserError } from "./src/errors.js";
import { loadFonts } from "./src/fonts.js";

PdfEditor.undoBytes = 60e6; // telefonun belleği azdır

let editor = null;
let dirty = false;
let fonts = null;

/** Yazı tipleri inemediyse (bağlantı koptu) sonraki işlemde yeniden denenir. */
const ready = () => (fonts ??= loadFonts().catch((e) => { fonts = null; throw e; }));

const state = () => ({ dirty, canUndo: editor.canUndo(), canRedo: editor.canRedo() });

const change = (name) => async (...args) => {
  await ready();
  const result = editor[name](...args);
  dirty = true;
  return { ...state(), result };
};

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
    const next = new PdfEditor(bytes, password);
    editor?.doc.destroy();
    editor = next;
    dirty = restored;
    ready().catch(() => {});
    return { ...state(), pages: editor.pages() };
  },
  pixels,
  items: (page) => editor.items(page),
  changes: () => editor.changes(),
  save: async () => editor.save(),
  saved() { editor.markSaved(); dirty = false; return state(); },
  backup: () => editor.backup(),
  ...Object.fromEntries(["replace", "addText", "placeImage", "replaceImage", "addImage", "moveItems", "deleteItems", "setField", "undo", "redo"]
    .map((name) => [name, change(name)])),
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
