import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, shell } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Backup } from "./backup.js";
import { PdfEditor } from "./engine.js";
import { UserError } from "./errors.js";
import { dictionary, fill, LANGS } from "./i18n.js";
import { CURRENCIES } from "./prices.js";
import { Store } from "./store.js";
import { latest, PAGE } from "./update.js";
import { readXlsx, writeXlsx } from "./xlsx.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const FILTERS = [{ name: "PDF", extensions: ["pdf"] }];
const EXCEL = [{ name: "Excel", extensions: ["xlsx"] }];
let win;
/**
 * Sekmelerdeki belgeler, numarasıyla: {id, editor, filePath, dirty, fresh, backup}.
 * fresh: henüz hiçbir dosyaya kaydedilmedi (resimlerden yapıldı).
 * İşlemler belgeyi hep parametreyle alır; beklerken başka sekmeye geçilse de yanlış belgeye yazılmaz.
 */
const docs = new Map();
let lastId = 0;
let pending = []; // pencere hazır olmadan açılması istenen dosyalar
let loaded = false;
let store;
let strings = {};
let stopOcr = false;

const pdfArgs = (argv, dir = process.cwd()) => argv.slice(1).filter((a) => /\.pdf$/i.test(a)).map((a) => path.resolve(dir, a)).filter((f) => fs.existsSync(f));
/** Dosya yöneticisinden açılması istenenler */
function openLater(files) {
  if (!files.length) return;
  if (loaded) win.webContents.send("open-files", files);
  else pending.push(...files);
}

const sameFile = (a, b) => (process.platform === "linux" ? a === b : a.toLowerCase() === b.toLowerCase());
/** Dosyanın açık olduğu belge */
const openAt = (file) => [...docs.values()].find((d) => sameFile(d.filePath, path.resolve(file)));
/** Başka sekmede açık olan dosyanın üzerine yazılmaz. */
function mustBeFree(target, but = null) {
  const d = openAt(target);
  if (d && d !== but && !d.fresh) throw new UserError("err.openFile");
}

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

const state = (d) => ({
  tab: d.id, path: d.filePath, name: path.basename(d.filePath), dirty: d.dirty,
  canUndo: d.editor.canUndo(), canRedo: d.editor.canRedo(), password: !!d.editor.password,
});
const whole = (d) => ({ ...state(d), pages: d.editor.pages() });

/** Geri alma belleği açık belgeler arasında bölüşülür. */
const shareMemory = () => { PdfEditor.undoBytes = Math.max(80e6, 400e6 / Math.max(1, docs.size)); };

function addDoc(editor, filePath, props = {}) {
  const id = ++lastId;
  const d = { id, editor, filePath, dirty: false, fresh: false, backup: null, ...props };
  d.backup ??= new Backup(app.getPath("userData"), undefined, `backup-${Date.now().toString(36)}-${id}`);
  docs.set(id, d);
  shareMemory();
  return d;
}

function dropDoc(d) {
  d.backup.drop();
  docs.delete(d.id);
  d.editor.close();
  shareMemory();
}

/** saved: yedekteki {backup, fresh}. Şifre gerekiyorsa {needPassword, wrong} döner. */
function openFile(file, password = null, saved = null) {
  file = path.resolve(file);
  const already = !saved && openAt(file);
  if (already && !already.fresh) return whole(already);
  let editor;
  try {
    editor = new PdfEditor(saved ? saved.backup.read() : fs.readFileSync(file), password);
  } catch (e) {
    if (e.key?.startsWith("password.")) return { needPassword: file, wrong: e.key === "password.wrong" };
    if (e.code === "ENOENT") throw new UserError("err.missing");
    throw e;
  }
  editor.pages(); // sayfaları okunamayan dosya sekme açmasın
  const d = addDoc(editor, file, saved ? { dirty: true, fresh: !!saved.fresh, backup: saved.backup } : {});
  if (!saved) store.opened(file);
  else if (!d.fresh) {
    // Özet, yedekle değil diskteki dosyayla karşılaştırsın
    try { editor.compareWith(fs.readFileSync(file), password); } catch { /* asıl dosya artık yok */ }
  }
  return whole(d);
}

function changed(d) {
  d.dirty = true;
  d.backup.schedule({ file: d.filePath, fresh: d.fresh }, () => d.editor.backup());
}

/** Önceki açılıştan kalan yedekler; açık belgelerinki sayılmaz. */
const leftovers = () => Backup.list(app.getPath("userData")).filter((b) => ![...docs.values()].some((d) => d.backup.name === b.name));

/** Yarım kalan yazma asıl dosyayı bozmasın diye önce geçici dosyaya yazar. */
function writeFile(d, target) {
  mustBeFree(target, d);
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, d.editor.save());
    fs.renameSync(tmp, target);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (["EPERM", "EBUSY", "EACCES"].includes(e.code))
      throw new UserError("err.write");
    throw e;
  }
  d.filePath = target;
  d.dirty = d.fresh = false;
  d.editor.markSaved();
  d.backup.drop();
  store.opened(target);
}

async function saveAs(d) {
  const p = path.parse(d.filePath);
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(p.dir, d.fresh ? p.base : `${p.name} - ${t("edited")}.pdf`), filters: FILTERS,
  });
  if (r.canceled) return false;
  writeFile(d, path.resolve(r.filePath));
  return true;
}

async function save(d) {
  if (d.fresh) return saveAs(d);
  writeFile(d, d.filePath);
  return true;
}

/** Kaydedilmemiş değişiklik varsa sorar; devam edilebilirse true. */
async function confirmDiscard(d) {
  if (!d.dirty) return true;
  const changes = d.editor.changes().texts.length;
  const { response } = await dialog.showMessageBox(win, {
    type: "question", message: t("confirm.text"),
    detail: [path.basename(d.filePath), changes && t("changes.count", { n: changes })].filter(Boolean).join("\n"), buttons: [t("save"), t("confirm.no"), t("cancel")], defaultId: 0, cancelId: 2, noLink: true,
  });
  if (response === 0) return save(d);
  return response !== 2;
}

// Belgeyi değiştiren motor işlemleri; sayfa düzenini değiştirebilenler sayfa listesini de döndürür
const CHANGES = ["replace", "addText", "placeImage", "replaceImage", "addImage", "addShape", "moveItems", "deleteItems",
  "cover", "tableRow", "replaceText", "changePrices", "orderImage", "setInk", "setPassword", "setTexts", "setField", "addMark", "removeMarks"];
const PAGE_CHANGES = ["arrangePages", "rotatePages", "insertBlank", "undo", "redo"];
const READS = ["items", "find", "priceColumns", "previewPrices", "changes", "marks"];
const progress = (ratio) => win.webContents.send("progress", ratio);

const change = (name, withPages) => (d, ...args) => {
  const result = d.editor[name](...args);
  if (result !== 0) changed(d); // 0: değişecek bir şey yoktu
  return { ...(withPages ? whole(d) : state(d)), result };
};

/** İlk parametre çağıran sekmenin belgesi (başlangıç sayfasında null) */
const handlers = {
  boot() {
    loaded = true;
    const files = [...pending, ...pdfArgs(process.argv)];
    pending = [];
    return {
      settings: settings(), strings, version: app.getVersion(), langs: LANGS, currencies: Object.keys(CURRENCIES), recent: store.recent(), files,
      recover: leftovers().map((b) => ({ id: b.name, name: path.basename(b.file), time: b.time })),
    };
  },
  setSettings(_d, next) {
    store.set(next);
    applySettings();
    return { settings: settings(), strings };
  },
  restore(_d, id, password) {
    const found = leftovers().find((b) => b.name === id);
    return openFile(found.file, password, { backup: new Backup(app.getPath("userData"), undefined, id), fresh: found.fresh });
  },
  dropBackups() { for (const b of leftovers()) new Backup(app.getPath("userData"), 0, b.name).drop(); },
  open: (_d, file, password = null) => openFile(file, password),
  /** Sekmeye geçilince belgenin son hali */
  show: (d) => whole(d),
  /** Kaydedilmemiş değişiklik varsa sorar; vazgeçilirse false */
  async closeTab(d) {
    if (!(await confirmDiscard(d))) return false;
    dropDoc(d);
    return true;
  },
  recent: () => store.recent(),
  render: (d, page, scale) => d.editor.render(page, Math.min(scale, 6)),
  ...Object.fromEntries(READS.map((name) => [name, (d, ...args) => d.editor[name](...args)])),
  ...Object.fromEntries(CHANGES.map((name) => [name, change(name, false)])),
  ...Object.fromEntries(PAGE_CHANGES.map((name) => [name, change(name, true)])),
  async pickPdfs() {
    const r = await dialog.showOpenDialog(win, { filters: FILTERS, properties: ["openFile", "multiSelections"] });
    return r.canceled ? [] : r.filePaths;
  },
  insertPdf(d, at, file, password = null) {
    try {
      return change("insertPdf", true)(d, at, fs.readFileSync(file), password);
    } catch (e) {
      if (e.key?.startsWith("password.")) return { needPassword: file, wrong: e.key === "password.wrong" };
      throw e;
    }
  },
  async extractPages(d, list) {
    const p = path.parse(d.filePath);
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(p.dir, `${p.name} - ${t("pages").toLocaleLowerCase(store.settings.lang)} ${list.map((i) => i + 1).join(",").slice(0, 40)}.pdf`), filters: FILTERS,
    });
    if (r.canceled) return null;
    mustBeFree(r.filePath);
    writeOut(r.filePath, d.editor.extractPages(list));
    return path.basename(r.filePath);
  },
  async ocr(d, list, langs) {
    stopOcr = false;
    store.set({ ocr: langs });
    const { startOcr, OCR_SCALE } = await import("./ocr.js");
    const sizes = d.editor.pages();
    let done = 0;
    const reader = await startOcr(store.ocrLangs().join("+"), (r) => progress((done + r) / list.length));
    const found = [];
    try {
      for (const page of list) {
        if (stopOcr) return null;
        const scale = Math.min(OCR_SCALE, 6000 / Math.max(sizes[page].width, sizes[page].height));
        found.push({ page, lines: await reader.read(d.editor.ocrImage(page, scale), scale) });
        progress(++done / list.length);
      }
    } finally {
      await reader.stop();
    }
    return stopOcr ? null : change("addOcr", false)(d, found);
  },
  stopOcr() { stopOcr = true; },
  async print(d) {
    const { printDocument } = await import("./print.js");
    return printDocument(d.editor, path.join(app.getPath("temp"), `pdf-editor-print-${process.pid}`), progress);
  },
  // ---- Excel
  async excelExport(d) {
    const table = d.editor.exportTable({ page: t("excel.page"), item: t("excel.item") });
    if (!table) throw new UserError("price.none");
    const p = path.parse(d.filePath);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(p.dir, `${p.name} - ${t("excel.prices")}.xlsx`), filters: EXCEL });
    if (r.canceled) return null;
    writeOut(r.filePath, writeXlsx(table.cells, p.name, table.widths));
    return { name: path.basename(r.filePath), count: table.cells.length - 1 };
  },
  async excelImport(d) {
    const r = await dialog.showOpenDialog(win, { filters: EXCEL, properties: ["openFile"], defaultPath: path.dirname(d.filePath) });
    if (r.canceled) return null;
    const found = d.editor.compareTable(readXlsx(fs.readFileSync(r.filePaths[0])));
    if (!found) throw new UserError("err.excelMatch");
    return found;
  },

  // ---- Dosya dönüştürme
  /** Kaydedilen dosya yoksa null; küçülmüyorsa {useless} */
  async shrink(d, level) {
    const before = d.editor.save().length;
    const bytes = await d.editor.shrink(level, progress);
    if (bytes.length > before * 0.97) return { useless: true };
    const p = path.parse(d.filePath);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(p.dir, `${p.name} - ${t("shrink.name")}.pdf`), filters: FILTERS });
    if (r.canceled) return null;
    // Açık dosyanın üzerine yazılırsa düzenlenmemiş kalite kaybolurdu
    if (sameFile(path.resolve(r.filePath), d.filePath)) throw new UserError("err.sameFile");
    mustBeFree(r.filePath);
    writeOut(r.filePath, bytes);
    return { name: path.basename(r.filePath), from: size(before), to: size(bytes.length) };
  },
  async exportImages(d, list, format, dpi) {
    const p = path.parse(d.filePath);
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
    const sizes = d.editor.pages();
    for (const [n, i] of list.entries()) {
      const scale = Math.min(dpi / 72, 8000 / Math.max(sizes[i].width, sizes[i].height));
      writeOut(target(i), d.editor.render(i, scale, 0, ext === "jpg"));
      progress((n + 1) / list.length);
      await new Promise(setImmediate);
    }
    return list.length;
  },
  openImages(_d, list, dir) {
    const editor = PdfEditor.fromImages(list);
    let name = t("fromImages.name");
    const folder = dir || app.getPath("documents");
    const taken = (file) => fs.existsSync(file) || openAt(file);
    for (let n = 2; taken(path.join(folder, `${name}.pdf`)); n++) name = `${t("fromImages.name")} (${n})`;
    const d = addDoc(editor, path.resolve(folder, `${name}.pdf`), { fresh: true });
    changed(d);
    return whole(d);
  },

  // ---- İmza ve kaşe
  stamps: () => store.stamps(),
  addStamp(_d, png) { store.addStamp(png); return store.stamps(); },
  deleteStamp(_d, id) { store.deleteStamp(id); return store.stamps(); },
  placeStamp: (d, page, id, center, max) => change("addImage", false)(d, page, store.stamp(id), center, max, true),
  clearRecent() { store.clearRecent(); },
  /** Lisans metinleri paketin dışında durur, bilgisayarın metin programında açılır */
  async licenses() {
    const problem = await shell.openPath(path.join(app.isPackaged ? process.resourcesPath : path.join(import.meta.dirname, ".."), "THIRD-PARTY.txt"));
    if (problem) throw new Error(problem);
  },
  async save(d) { return (await save(d)) ? state(d) : null; },
  async saveAs(d) { return (await saveAs(d)) ? state(d) : null; },

  // ---- Yeni sürüm
  checkUpdate: () => (store.settings.updates ? latest((...args) => net.fetch(...args), app.getVersion()) : null),
  openDownload: () => shell.openExternal(PAGE),
};

for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(name, async (_e, tab, ...args) => {
    try {
      return { ok: await fn(docs.get(tab) ?? null, ...args) };
    } catch (e) {
      console.error(e);
      return { error: e instanceof UserError ? t(e.key, e.params) : `${t("err.generic")}: ${e.message}` };
    }
  });
}

function createWindow() {
  // Mac'te kopyala/yapıştır ve ⌘Q menüden çalışır; Windows'ta menü gerekmez.
  // Hazır pencere menüsü ⌘W ile pencereyi kapatırdı; burada ⌘W sekmeyi kapatır.
  Menu.setApplicationMenu(process.platform !== "darwin" ? null
    : Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "window", submenu: [{ role: "minimize" }, { role: "zoom" }] }]));
  win = new BrowserWindow({
    width: 1200, height: 900, minWidth: 640, minHeight: 480, backgroundColor: nativeTheme.shouldUseDarkColors ? "#17191d" : "#e9ebee", title: "PDF Editor",
    webPreferences: { preload: path.join(here, "preload.cjs") },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  let closing = false;
  let asking = false;
  win.on("close", async (e) => {
    const unsaved = [...docs.values()].filter((d) => d.dirty);
    if (closing || !unsaved.length) return;
    e.preventDefault();
    if (asking) return;
    asking = true;
    try {
      for (const d of unsaved) {
        win.webContents.send("show-tab", d.id); // sorulan belge ekranda görünsün
        if (!(await confirmDiscard(d))) return;
      }
      for (const d of docs.values()) d.backup.drop();
      closing = true;
      win.close();
    } catch (err) {
      dialog.showErrorBox(t("err.saveTitle"), err instanceof UserError ? t(err.key) : err.message);
    } finally {
      asking = false;
    }
  });
  win.loadFile(path.join(here, "index.html"));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_e, argv, dir) => {
    openLater(pdfArgs(argv, dir));
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  // Finder'dan "Birlikte Aç" veya simgeye sürükleme
  app.on("open-file", (e, file) => {
    e.preventDefault();
    openLater([file]);
  });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    store = new Store(app.getPath("userData"), app.getLocale());
    applySettings();
    createWindow();
  });
}
