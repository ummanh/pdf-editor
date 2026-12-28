// Taranmış sayfalarda yazı tanıma; dil dosyaları programın içindedir, internet gerekmez.
import path from "node:path";
import { createWorker } from "tesseract.js";

const DATA = path.join(import.meta.dirname, "../assets/ocr");
export const OCR_SCALE = 300 / 72;

const TABLE = "11"; // dağınık yazı: hücreler tek tek okunur
const PAGE = "3"; // olağan sayfa düzeni

/** read: 300 dpi sayfa görüntüsünden satır satır kelimeler: [[{text, bbox (punto)}]] */
export async function startOcr(langs, onProgress) {
  const worker = await createWorker(langs, 1, {
    langPath: DATA, cacheMethod: "none", gzip: true,
    logger: (m) => { if (m.status === "recognizing text") onProgress(m.progress); },
    errorHandler: () => {}, // hata recognize çağrısından da gelir
  });
  return {
    async read({ png, table }, scale = OCR_SCALE) {
      await worker.setParameters({ tessedit_pageseg_mode: table ? TABLE : PAGE });
      const { data } = await worker.recognize(Buffer.from(png), {}, { blocks: true, text: false });
      const lines = [];
      for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
        lines.push(l.words.filter((w) => w.confidence > 30 && !/^[|_\-—–~=.,'‘’`"]+$/.test(w.text))
          // Yıldızlar (***) k veya x gibi okunur
          .map((w) => ({ text: w.text.replace(/^([kx*])\1{2,}$/i, (m) => "*".repeat(m.length)), bbox: [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1].map((v) => v / scale) })));
      }
      return lines;
    },
    stop: () => worker.terminate(),
  };
}
