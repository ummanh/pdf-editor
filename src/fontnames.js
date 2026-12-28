// PDF'teki yazı tipi adlarını sadeleştirir ve eldeki yazı tiplerinden uygun olanları seçer.

export function normalizeName(name) {
  return name
    .replace(/^[A-Z]{6}\+/, "")
    .toLowerCase()
    .replace(/oblique/g, "italic")
    .replace(/[^a-z0-9]/g, "")
    .replace(/regular|psmt|mt$|ps(?=bold|italic|mt|$)/g, "")
    .replace(/mt$/, "");
}

export function styleOf(name) {
  return {
    bold: /bold|black|heavy|semibold|demi/i.test(name),
    italic: /italic|oblique/i.test(name),
  };
}

// Bazı programlar bu düz yazı tiplerini yanlışlıkla tırnaklı (serif) diye işaretler
const SANS = /arial|arimo|calibri|carlito|helvetica|verdana|tahoma|segoe|trebuchet|sans/;

/** Önce birebir ad, sonra benzer genel yazı tipleri; hepsi {file, subfont}. index: ad → yazı tipi */
export function pickFonts(index, name, { bold, italic, serif, mono }) {
  const suffix = (bold ? "bold" : "") + (italic ? "italic" : "");
  const base = normalizeName(name).replace(/bold|italic/g, "");
  const generic = mono || /courier|mono/.test(base) ? "couriernew"
    : (serif && !SANS.test(base)) || /times|(?<!sans)serif/.test(base) ? "timesnewroman" : "arial";
  const wanted = [base + suffix, generic + suffix, "arial" + suffix, "segoeui" + suffix, "segoeui", "segoeuisymbol", "arialunicode", "helveticaneue"];
  if (suffix === "") wanted.unshift(normalizeName(name));
  const same = new Set([base + suffix, ...(suffix === "" ? [normalizeName(name)] : [])]);
  return [...new Set(wanted)].filter((w) => index.has(w)).map((w) => ({ ...index.get(w), exact: same.has(w) }));
}
