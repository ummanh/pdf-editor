import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Backup } from "./backup.js";
import { PdfEditor } from "./engine.js";
import { UserError } from "./errors.js";
import { dictionary, fill, LANGS } from "./i18n.js";
import { CURRENCIES } from "./prices.js";
import { Store } from "./store.js";
import { readXlsx, writeXlsx } from "./xlsx.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const FILTERS = [{ name: "PDF", extensions: ["pdf"] }];
const EXCEL = [{ name: "Excel", extensions: ["xlsx"] }];
let win;
let editor = null;
let filePath = null;
let dirty = false;
let pending = null; // pencere hazır olmadan açılması istenen dosya (Mac)
let loaded = false;
let backup;
let store;
let fresh = false; // belge henüz hiçbir dosyaya kaydedilmedi (resimlerden yapıldı)
let strings = {};
let stopOcr = false;

const pdfArg = (argv) => argv.slice(1).find((a) => /\.pdf$/i.test(a) && fs.existsSync(a));

const t = (key, params) => fill(strings[key] ?? key, params);
/** Kullanıcının seçtiği yere yazar; dosya başka programda açıksa anlaşılır hata verir. */
function writeOut(target, bytes) {
  try {
    fs.writeFileSync(target, bytes);
  } catch (e) {
    throw ["EPERM", "EBUSY", "EACCES"].includes(e.code) ? new UserError("err.write") : e;
  }
}
const size = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);

function applySettings() {
  strings = dictionary(store.settings.lang);
  nativeTheme.themeSource = store.settings.theme;
}
const settings = () => ({ ...store.settings, ocr: store.ocrLangs() });

function state() {
  win.setTitle(filePath ? `${dirty ? "● " : ""}${path.basename(filePath)} – PDF Editor` : "PDF Editor");
  return {
    name: filePath && path.basename(filePath), dirty,
    canUndo: !!editor?.canUndo(), canRedo: !!editor?.canRedo(), password: !!editor?.password,
  };
}

/** saved: yedekteki {bytes, fresh}. Şifre gerekiyorsa {needPassword, wrong} döner. */
function openFile(file, password = null, saved = null) {
  const bytes = saved?.bytes;
  file = path.resolve(file);
  let next;
  try {
    next = new PdfEditor(bytes ?? fs.readFileSync(file), password);
  } catch (e) {
    if (e.key?.startsWith("password.")) return { needPassword: file, wrong: e.key === "password.wrong" };
    if (e.code === "ENOENT") throw new UserError("err.missing");
    throw e;
  }
  const pages = next.pages();
  editor = next;
  filePath = file;
  dirty = !!bytes;
  fresh = !!saved?.fresh;
  if (!bytes) { backup.drop(); store.opened(file); }
  else if (!fresh) {
    // Özet, yedekle değil diskteki dosyayla karşılaştırsın
    try { editor.compareWith(fs.readFileSync(file), password); } catch { /* asıl dosya artık yok */ }
  }
  return { ...state(), pages };
}

function changed() {
  dirty = true;
  backup.schedule({ file: filePath, fresh }, () => editor.backup());
}

/** Yarım kalan yazma asıl dosyayı bozmasın diye önce geçici dosyaya yazar. */
function writeFile(target) {
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, editor.save());
    fs.renameSync(tmp, target);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (["EPERM", "EBUSY", "EACCES"].includes(e.code))
      throw new UserError("err.write");
    throw e;
  }
  filePath = target;
  dirty = fresh = false;
  editor.markSaved();
  backup.drop();
  store.opened(target);
}

async function saveAs() {
  const p = path.parse(filePath);
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(p.dir, fresh ? p.base : `${p.name} - ${t("edited")}.pdf`), filters: FILTERS,
  });
  if (r.canceled) return false;
  writeFile(r.filePath);
  return true;
}

async function save() {
  if (fresh) return saveAs();
  writeFile(filePath);
  return true;
}

/** Kaydedilmemiş değişiklik varsa sorar; devam edilebilirse true. */
async function confirmDiscard() {
  if (!dirty) return true;
  const changes = editor.changes().texts.length;
  const { response } = await dialog.showMessageBox(win, {
    type: "question", message: t("confirm.text"),
    detail: [path.basename(filePath), changes && t("changes.count", { n: changes })].filter(Boolean).join("\n"), buttons: [t("save"), t("confirm.no"), t("cancel")], defaultId: 0, cancelId: 2, noLink: true,
  });
  if (response === 0) return save();
  return response !== 2;
}

// Belgeyi değiştiren motor işlemleri; sayfa düzenini değiştirebilenler sayfa listesini de döndürür
const CHANGES = ["replace", "addText", "placeImage", "replaceImage", "addImage", "addShape", "moveItems", "deleteItems",
  "cover", "tableRow", "replaceText", "changePrices", "setPassword", "setTexts", "setField", "addMark", "removeMarks"];
const PAGE_CHANGES = ["arrangePages", "rotatePages", "insertBlank", "undo", "redo"];
const READS = ["items", "find", "priceColumns", "previewPrices", "changes", "marks"];
const progress = (ratio) => win.webContents.send("progress", ratio);

const change = (name, withPages) => (...args) => {
  const result = editor[name](...args);
  if (result !== 0) changed(); // 0: değişecek bir şey yoktu
  return { ...state(), result, ...(withPages && { pages: editor.pages() }) };
};

const handlers = {
  boot() {
    loaded = true;
    const found = backup.find();
    return {
      settings: settings(), strings, version: app.getVersion(), langs: LANGS, currencies: Object.keys(CURRENCIES), recent: store.recent(), file: pending ?? pdfArg(process.argv) ?? null,
      recover: found && { name: path.basename(found.file), time: found.time },
    };
  },
  setSettings(next) {
    store.set(next);
    applySettings();
    return { settings: settings(), strings };
  },
  restore(password) {
    const found = backup.find();
    return openFile(found.file, password, { bytes: backup.read(), fresh: found.fresh });
  },
  dropBackup() { backup.drop(); },
  async open(file, password = null) {
    if (password === null && !(await confirmDiscard())) return null;
    if (!file) {
      const r = await dialog.showOpenDialog(win, { filters: FILTERS, properties: ["openFile"] });
      if (r.canceled) return null;
      file = r.filePaths[0];
    }
    return openFile(file, password);
  },
  render: (page, scale) => editor.render(page, Math.min(scale, 6)),
  ...Object.fromEntries(READS.map((name) => [name, (...args) => editor[name](...args)])),
  ...Object.fromEntries(CHANGES.map((name) => [name, change(name, false)])),
  ...Object.fromEntries(PAGE_CHANGES.map((name) => [name, change(name, true)])),
  async pickPdfs() {
    const r = await dialog.showOpenDialog(win, { filters: FILTERS, properties: ["openFile", "multiSelections"] });
    return r.canceled ? [] : r.filePaths;
  },
  insertPdf(at, file, password = null) {
    try {
      return change("insertPdf", true)(at, fs.readFileSync(file), password);
    } catch (e) {
      if (e.key?.startsWith("password.")) return { needPassword: file, wrong: e.key === "password.wrong" };
      throw e;
    }
  },
  async extractPages(list) {
    const p = path.parse(filePath);
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(p.dir, `${p.name} - ${t("pages").toLocaleLowerCase(store.settings.lang)} ${list.map((i) => i + 1).join(",").slice(0, 40)}.pdf`), filters: FILTERS,
    });
    if (r.canceled) return null;
    writeOut(r.filePath, editor.extractPages(list));
    return path.basename(r.filePath);
  },
  async ocr(list, langs) {
    stopOcr = false;
    store.set({ ocr: langs });
    const { startOcr, OCR_SCALE } = await import("./ocr.js");
    const sizes = editor.pages();
    let done = 0;
    const reader = await startOcr(store.ocrLangs().join("+"), (r) => progress((done + r) / list.length));
    const found = [];
    try {
      for (const page of list) {
        if (stopOcr) return null;
        const scale = Math.min(OCR_SCALE, 6000 / Math.max(sizes[page].width, sizes[page].height));
        found.push({ page, lines: await reader.read(editor.ocrImage(page, scale), scale) });
        progress(++done / list.length);
      }
    } finally {
      await reader.stop();
    }
    return stopOcr ? null : change("addOcr", false)(found);
  },
  stopOcr() { stopOcr = true; },
  async print() {
    const { printDocument } = await import("./print.js");
    return printDocument(editor, path.join(app.getPath("temp"), `pdf-editor-print-${process.pid}`), progress);
  },
  // ---- Excel
  async excelExport() {
    const table = editor.exportTable({ page: t("excel.page"), item: t("excel.item") });
    if (!table) throw new UserError("price.none");
    const p = path.parse(filePath);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(p.dir, `${p.name} - ${t("excel.prices")}.xlsx`), filters: EXCEL });
    if (r.canceled) return null;
    writeOut(r.filePath, writeXlsx(table.cells, p.name, table.widths));
    return { name: path.basename(r.filePath), count: table.cells.length - 1 };
  },
  async excelImport() {
    const r = await dialog.showOpenDialog(win, { filters: EXCEL, properties: ["openFile"], defaultPath: path.dirname(filePath) });
    if (r.canceled) return null;
    const found = editor.compareTable(readXlsx(fs.readFileSync(r.filePaths[0])));
    if (!found) throw new UserError("err.excelMatch");
    return found;
  },

  // ---- Dosya dönüştürme
  /** Kaydedilen dosya yoksa null; küçülmüyorsa {useless} */
  async shrink(level) {
    const before = editor.save().length;
    const bytes = await editor.shrink(level, progress);
    if (bytes.length > before * 0.97) return { useless: true };
    const p = path.parse(filePath);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(p.dir, `${p.name} - ${t("shrink.name")}.pdf`), filters: FILTERS });
    if (r.canceled) return null;
    // Açık dosyanın üzerine yazılırsa düzenlenmemiş kalite kaybolurdu
    if (path.resolve(r.filePath) === path.resolve(filePath)) throw new UserError("err.sameFile");
    writeOut(r.filePath, bytes);
    return { name: path.basename(r.filePath), from: size(before), to: size(bytes.length) };
  },
  async exportImages(list, format, dpi) {
    const p = path.parse(filePath);
    const ext = format === "png" ? "png" : "jpg";
    let target;
    if (list.length === 1) {
      const r = await dialog.showSaveDialog(win, { defaultPath: path.join(p.dir, `${p.name} - ${list[0] + 1}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
      if (r.canceled) return 0;
      target = () => r.filePath;
    } else {
      const r = await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"], defaultPath: p.dir });
      if (r.canceled) return 0;
      const dir = r.filePaths[0];
      const name = (tag) => (i) => path.join(dir, `${p.name}${tag} - ${i + 1}.${ext}`);
      // Klasördeki eski dosyaların üzerine yazılmaz
      target = name("");
      for (let n = 2; list.some((i) => fs.existsSync(target(i))); n++) target = name(` (${n})`);
    }
    const sizes = editor.pages();
    for (const [n, i] of list.entries()) {
      const scale = Math.min(dpi / 72, 8000 / Math.max(sizes[i].width, sizes[i].height));
      writeOut(target(i), editor.render(i, scale, 0, ext === "jpg"));
      progress((n + 1) / list.length);
      await new Promise(setImmediate);
    }
    return list.length;
  },
  async openImages(list, dir) {
    if (!(await confirmDiscard())) return null;
    const next = PdfEditor.fromImages(list);
    editor = next;
    let name = t("fromImages.name");
    const folder = dir || app.getPath("documents");
    for (let n = 2; fs.existsSync(path.join(folder, `${name}.pdf`)); n++) name = `${t("fromImages.name")} (${n})`;
    filePath = path.join(folder, `${name}.pdf`);
    fresh = true;
    changed();
    return { ...state(), pages: editor.pages() };
  },

  // ---- İmza ve kaşe
  stamps: () => store.stamps(),
  addStamp(png) { store.addStamp(png); return store.stamps(); },
  deleteStamp(id) { store.deleteStamp(id); return store.stamps(); },
  placeStamp: (page, id, center, max) => change("addImage", false)(page, store.stamp(id), center, max),
  clearRecent() { store.clearRecent(); },
  /** Lisans metinleri paketin dışında durur, bilgisayarın metin programında açılır */
  async licenses() {
    const problem = await shell.openPath(path.join(app.isPackaged ? process.resourcesPath : path.join(import.meta.dirname, ".."), "THIRD-PARTY.txt"));
    if (problem) throw new Error(problem);
  },
  async save() { return (await save()) ? state() : null; },
  async saveAs() { return (await saveAs()) ? state() : null; },
};

for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(name, async (_e, ...args) => {
    try {
      return { ok: await fn(...args) };
    } catch (e) {
      console.error(e);
      return { error: e instanceof UserError ? t(e.key, e.params) : `${t("err.generic")}: ${e.message}` };
    }
  });
}

function createWindow() {
  // Mac'te kopyala/yapıştır ve ⌘Q menüden çalışır; Windows'ta menü gerekmez
  Menu.setApplicationMenu(process.platform !== "darwin" ? null
    : Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]));
  win = new BrowserWindow({
    width: 1200, height: 900, minWidth: 640, minHeight: 480, backgroundColor: nativeTheme.shouldUseDarkColors ? "#17191d" : "#e9ebee", title: "PDF Editor",
    webPreferences: { preload: path.join(here, "preload.cjs") },
  });
  win.on("page-title-updated", (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  let closing = false;
  win.on("close", async (e) => {
    if (closing || !dirty) return;
    e.preventDefault();
    try {
      if (await confirmDiscard()) { backup.drop(); closing = true; win.close(); }
    } catch (err) {
      dialog.showErrorBox(t("err.saveTitle"), err instanceof UserError ? t(err.key) : err.message);
    }
  });
  win.loadFile(path.join(here, "index.html"));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_e, argv) => {
    if (win.isMinimized()) win.restore();
    win.focus();
    const file = pdfArg(argv);
    if (file) win.webContents.send("open-file", file);
  });
  // Finder'dan "Birlikte Aç" veya simgeye sürükleme
  app.on("open-file", (e, file) => {
    e.preventDefault();
    if (loaded) win.webContents.send("open-file", file);
    else pending = file;
  });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    store = new Store(app.getPath("userData"), app.getLocale());
    applySettings();
    backup = new Backup(app.getPath("userData"));
    createWindow();
  });
}
