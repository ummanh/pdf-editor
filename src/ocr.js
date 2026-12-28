// Taranmış sayfalarda yazı tanıma; dil dosyaları programın içindedir, internet gerekmez.
import path from "node:path";
import { createWorker } from "tesseract.js";
import { OCR_SCALE, PAGE, TABLE, toLines } from "./words.js";

export { OCR_SCALE };

const DATA = path.join(import.meta.dirname, "../assets/ocr");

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
      return toLines(data.blocks, scale);
    },
    stop: () => worker.terminate(),
  };
}
