// PDF'i küçültme: resimler sayfada göründükleri boyun gerektirdiği çözünürlüğe indirilir ve JPEG olarak yazılır.
import * as mupdf from "../mupdf/mupdf.js";
import { findImages } from "./content.js";

export const LEVELS = { small: { dpi: 100, quality: 55 }, medium: { dpi: 150, quality: 70 }, high: { dpi: 220, quality: 82 } };

/** Resim nesnesi → sayfalardaki en büyük boyu (punto) */
export function imageSizes(page, sizes) {
  for (const { target } of findImages(page)) {
    if (!target.xobj?.isIndirect()) continue; // sayfa akışına gömülü küçük resimler
    const [a, b, c, d] = target.ctm;
    const id = target.xobj.asIndirect();
    const old = sizes.get(id) ?? { ref: target.xobj, w: 0, h: 0 };
    sizes.set(id, { ref: old.ref, w: Math.max(old.w, Math.hypot(a, b)), h: Math.max(old.h, Math.hypot(c, d)) });
  }
}

/** Resmi yerinde küçültür; kazanç yoksa dokunmaz. */
export function shrinkImage(doc, { ref, w, h }, { dpi, quality }) {
  const obj = ref; // resolve() kullanılmaz: mupdf nesneyi akışından koparıyor
  const has = (k) => !obj.get(k).isNull();
  // Tek renkli taramalar ve maskeler JPEG'de büyür veya bozulur
  if (obj.get("ImageMask").valueOf() === true || has("Mask") || (has("BitsPerComponent") && obj.get("BitsPerComponent").asNumber() === 1)) return;
  if (has("SMask") && !obj.get("SMask").get("Matte").isNull()) return;
  const img = doc.loadImage(ref);
  try {
    const [iw, ih] = [img.getWidth(), img.getHeight()];
    const f = Math.min(1, Math.max(w / 72 * dpi / iw, h / 72 * dpi / ih));
    const [nw, nh] = [Math.max(1, Math.round(iw * f)), Math.max(1, Math.round(ih * f))];
    if (iw * ih < 4096) return;
    const gray = img.getColorSpace()?.isGray();
    const pix = new mupdf.Pixmap(gray ? mupdf.ColorSpace.DeviceGray : mupdf.ColorSpace.DeviceRGB, [0, 0, nw, nh], false);
    pix.clear(255);
    // Saydamlık ayrı bir nesnede olduğu gibi kalır; burada yalnızca renkler çizilir
    const plain = has("SMask") ? new mupdf.Image(img.toPixmap()) : null;
    const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
    dev.fillImage(plain ?? img, [nw, 0, 0, nh, 0, 0], 1);
    dev.close();
    const jpeg = Buffer.from(pix.asJPEG(quality, false));
    pix.destroy();
    plain?.destroy();
    if (jpeg.length > obj.get("Length").asNumber() * 0.9) return;
    ref.writeRawStream(jpeg);
    for (const k of ["DecodeParms", "Decode", "Intent", "Metadata"]) obj.delete(k);
    ref.put("Filter", doc.newName("DCTDecode"));
    ref.put("Width", nw);
    ref.put("Height", nh);
    ref.put("BitsPerComponent", 8);
    ref.put("ColorSpace", doc.newName(gray ? "DeviceGray" : "DeviceRGB"));
  } finally {
    img.destroy();
  }
}
