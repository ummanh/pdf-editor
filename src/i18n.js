// Arayüz dilleri. Metinler lang/ klasöründe, her dil kendi dosyasındadır; eksik metin İngilizceden gelir.
import fs from "node:fs";
import path from "node:path";

/** ocr: yazı tanıma dilinin dosya adı (assets/ocr) */
export const LANGS = [
  { id: "tr", name: "Türkçe", ocr: "tur" },
  { id: "az", name: "Azərbaycanca", ocr: "aze" },
  { id: "en", name: "English", ocr: "eng" },
  { id: "ru", name: "Русский", ocr: "rus" },
  { id: "uk", name: "Українська", ocr: "ukr" },
  { id: "kk", name: "Қазақша", ocr: "kaz" },
  { id: "de", name: "Deutsch", ocr: "deu" },
  { id: "fr", name: "Français", ocr: "fra" },
  { id: "es", name: "Español", ocr: "spa" },
  { id: "it", name: "Italiano", ocr: "ita" },
  { id: "pt", name: "Português", ocr: "por" },
  { id: "pl", name: "Polski", ocr: "pol" },
];

const read = (id) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "lang", `${id}.json`), "utf8"));
export const dictionary = (id) => ({ ...read("en"), ...read(id) });

export const fill = (text, params = {}) => text.replace(/\{(\w+)\}/g, (m, k) => params[k] ?? m);
