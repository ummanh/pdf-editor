// Telefonda kurulu yazı tipleri okunamaz; onların yerine aynı genişlikteki ücretsiz benzerleri kullanılır.
import { normalizeName, pickFonts } from "./fontnames.js";

export { styleOf } from "./fontnames.js";

const FAMILIES = {
  Arimo: ["arial", "helvetica", "liberationsans", "arimo"],
  Tinos: ["timesnewroman", "times", "liberationserif", "tinos"],
  Cousine: ["couriernew", "courier", "liberationmono", "cousine"],
  Carlito: ["calibri", "carlito"],
};
const STYLES = { Regular: "", Bold: "bold", Italic: "italic", BoldItalic: "bolditalic" };

const index = new Map();
const files = new Map();
for (const [family, names] of Object.entries(FAMILIES)) for (const [style, suffix] of Object.entries(STYLES)) {
  const file = `${family}-${style}.ttf`;
  files.set(file, null);
  for (const n of names) index.set(n + suffix, { file, subfont: 0, psName: `${family}-${style}` });
}

/** Benzeri birebir sayılmaz: belgenin kendi yazı tipinde harf varsa önce o kullanılır. */
export const findFonts = (name, style) => pickFonts(index, name, style)
  .map((f) => ({ ...f, exact: f.exact && normalizeName(name).startsWith(f.file.split("-")[0].toLowerCase()) }));
export const fontBytes = (file) => files.get(file);

/** Düzenleme sırasında beklenmesin diye hepsi baştan belleğe alınır. */
export const loadFonts = () => Promise.all([...files.keys()].map(async (file) => {
  const r = await fetch(new URL(`../fonts/${file}`, import.meta.url));
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  files.set(file, new Uint8Array(await r.arrayBuffer()));
}));
