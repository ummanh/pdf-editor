// Yazı tanımanın bilgisayar ve telefon için ortak bölümü.
export const OCR_SCALE = 300 / 72;
export const TABLE = "11"; // dağınık yazı: hücreler tek tek okunur
export const PAGE = "3"; // olağan sayfa düzeni

/** Tanıma sonucundan satır satır kelimeler: [[{text, bbox (punto)}]] */
export function toLines(blocks, scale) {
  const lines = [];
  for (const b of blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    lines.push(l.words.filter((w) => w.confidence > 30 && !/^[|_\-—–~=.,'‘’`"]+$/.test(w.text))
      // Yıldızlar (***) k veya x gibi okunur
      .map((w) => ({ text: w.text.replace(/^([kx*])\1{2,}$/i, (m) => "*".repeat(m.length)), bbox: [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1].map((v) => v / scale) })));
  }
  return lines;
}
