// Programın kendi klasöründe tutulanlar: ayarlar, son açılan dosyalar, imza ve kaşeler.
import fs from "node:fs";
import path from "node:path";
import { LANGS } from "./i18n.js";

const MAX_RECENT = 8;
const OCR = LANGS.map((l) => l.ocr);

export class Store {
  constructor(dir, locale) {
    this.dir = dir;
    const base = locale.toLowerCase().split("-")[0];
    this.settings = { lang: LANGS.some((l) => l.id === base) ? base : "en", theme: "system", summary: true, updates: true, ocr: null };
    this.set(this.#read("settings.json", {}), false);
  }

  #read(name, fallback) {
    try { return JSON.parse(fs.readFileSync(path.join(this.dir, name), "utf8")); } catch { return fallback; }
  }

  #write(name, value) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, name), JSON.stringify(value));
  }

  /** Tanınmayan değerler atlanır. */
  set(next, save = true) {
    const s = this.settings;
    if (LANGS.some((l) => l.id === next.lang)) s.lang = next.lang;
    if (["system", "light", "dark"].includes(next.theme)) s.theme = next.theme;
    if (typeof next.summary === "boolean") s.summary = next.summary;
    if (typeof next.updates === "boolean") s.updates = next.updates;
    if (Array.isArray(next.ocr)) s.ocr = OCR.filter((l) => next.ocr.includes(l));
    if (save) this.#write("settings.json", s);
  }

  /** Yazı tanımada kullanılacak diller; seçilmemişse arayüz dilinden bulunur. */
  ocrLangs() {
    if (this.settings.ocr?.length) return this.settings.ocr;
    if (["tr", "az"].includes(this.settings.lang)) return ["aze", "tur", "eng"];
    return [...new Set([LANGS.find((l) => l.id === this.settings.lang).ocr, "eng"])];
  }

  recent() {
    const list = this.#read("recent.json", []);
    return (Array.isArray(list) ? list : []).filter((f) => typeof f === "string" && fs.existsSync(f))
      .map((file) => ({ file, name: path.basename(file), folder: path.dirname(file) }));
  }

  opened(file) {
    this.#write("recent.json", [file, ...this.recent().map((r) => r.file).filter((f) => f !== file)].slice(0, MAX_RECENT));
  }

  clearRecent() { this.#write("recent.json", []); }

  #stamp(id) {
    if (!/^\d+$/.test(id)) throw new Error("stamp");
    return path.join(this.dir, "stamps", `${id}.png`);
  }

  stamps() {
    const dir = path.join(this.dir, "stamps");
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => /^\d+\.png$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b))
      .map((f) => ({ id: f.slice(0, -4), png: fs.readFileSync(path.join(dir, f)) }));
  }

  addStamp(png) {
    fs.mkdirSync(path.join(this.dir, "stamps"), { recursive: true });
    fs.writeFileSync(this.#stamp(String(Date.now())), png);
  }

  stamp(id) { return fs.readFileSync(this.#stamp(id)); }
  deleteStamp(id) { fs.rmSync(this.#stamp(id), { force: true }); }
}
