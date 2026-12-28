// Bilgisayarda (Windows veya Mac) kurulu yazı tiplerini PDF'teki yazı tipi adlarıyla eşleştirir.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DIRS = process.platform === "darwin" ? [
  path.join(os.homedir(), "Library/Fonts"),
  "/Library/Fonts",
  "/System/Library/Fonts/Supplemental",
  "/System/Library/Fonts",
  // Calibri gibi Office yazı tipleri Mac'te programların içinde durur
  ...["Word", "Excel", "PowerPoint"].map((n) => `/Applications/Microsoft ${n}.app/Contents/Resources/DFonts`),
] : [
  path.join(process.env.WINDIR || "C:\\Windows", "Fonts"),
  path.join(process.env.LOCALAPPDATA || "", "Microsoft", "Windows", "Fonts"),
];

export function normalizeName(name) {
  return name
    .replace(/^[A-Z]{6}\+/, "")
    .toLowerCase()
    .replace(/oblique/g, "italic")
    .replace(/[^a-z0-9]/g, "")
    .replace(/regular|psmt|mt$|ps(?=bold|italic|mt|$)/g, "")
    .replace(/mt$/, "");
}

/** Dosyanın tamamını okumadan "name" tablosundaki PostScript ve tam adları çıkarır. */
function readNames(file) {
  const fd = fs.openSync(file, "r");
  try {
    const read = (pos, len) => {
      const b = Buffer.alloc(len);
      const n = fs.readSync(fd, b, 0, len, pos);
      return b.subarray(0, n);
    };
    const head = read(0, 12);
    let offsets = [0];
    if (head.toString("latin1", 0, 4) === "ttcf") {
      const n = head.readUInt32BE(8);
      const t = read(12, n * 4);
      offsets = Array.from({ length: n }, (_, i) => t.readUInt32BE(i * 4));
    }
    return offsets.map((off) => {
      const names = new Set();
      let psName = "";
      const count = read(off, 12).readUInt16BE(4);
      const dir = read(off + 12, count * 16);
      for (let i = 0; i < count; i++) {
        if (dir.toString("latin1", i * 16, i * 16 + 4) !== "name") continue;
        const t = read(dir.readUInt32BE(i * 16 + 8), dir.readUInt32BE(i * 16 + 12));
        const strings = t.readUInt16BE(4);
        for (let r = 0; r < t.readUInt16BE(2); r++) {
          const p = 6 + r * 12;
          const id = t.readUInt16BE(p + 6);
          const platform = t.readUInt16BE(p); // 3: Windows (UTF-16), 1: Mac (tek bayt)
          if ((platform !== 3 && platform !== 1) || (id !== 4 && id !== 6)) continue;
          const start = strings + t.readUInt16BE(p + 10);
          const raw = Buffer.from(t.subarray(start, start + t.readUInt16BE(p + 8)));
          const value = platform === 3 ? raw.swap16().toString("utf16le") : raw.toString("latin1");
          if (id === 6) psName ||= value;
          names.add(normalizeName(value));
        }
      }
      return { names, psName };
    });
  } finally {
    fs.closeSync(fd);
  }
}

let index;
function fontIndex() {
  if (index) return index;
  index = new Map();
  for (const dir of DIRS) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!/\.(ttf|otf|ttc)$/i.test(f)) continue;
      const file = path.join(dir, f);
      try {
        readNames(file).forEach(({ names, psName }, subfont) => {
          for (const n of names) if (n && !index.has(n)) index.set(n, { file, subfont, psName: psName || n });
        });
      } catch {
        // Okunamayan yazı tipi dosyası yalnızca listeye girmez.
      }
    }
  }
  return index;
}

export function styleOf(name) {
  return {
    bold: /bold|black|heavy|semibold|demi/i.test(name),
    italic: /italic|oblique/i.test(name),
  };
}

/** Önce birebir ad, sonra benzer genel yazı tipleri; hepsi {file, subfont}. */
export function findFonts(name, { bold, italic, serif, mono }) {
  const suffix = (bold ? "bold" : "") + (italic ? "italic" : "");
  const base = normalizeName(name).replace(/bold|italic/g, "");
  const generic = mono || /courier|mono/.test(base) ? "couriernew"
    : serif || /times|serif(?!s)/.test(base) ? "timesnewroman" : "arial";
  const wanted = [base + suffix, generic + suffix, "arial" + suffix, "segoeui" + suffix, "segoeui", "segoeuisymbol", "arialunicode", "helveticaneue"];
  if (suffix === "") wanted.unshift(normalizeName(name));
  const idx = fontIndex();
  const same = new Set([base + suffix, ...(suffix === "" ? [normalizeName(name)] : [])]);
  return [...new Set(wanted)].filter((w) => idx.has(w)).map((w) => ({ ...idx.get(w), exact: same.has(w) }));
}
