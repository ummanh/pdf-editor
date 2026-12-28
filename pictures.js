// Seçilen resim dosyalarını PDF'e hazırlar: biçim çevirme ve imza fotoğrafının zeminini silme. t() sayfanın kendi betiğindedir.

const make = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};
const imageUrl = (bytes) => URL.createObjectURL(new Blob([bytes], { type: "image/png" }));

/** JPEG içindeki çevirme bilgisi (telefon fotoğrafları); PDF bunu dikkate almaz. */
function isTurned(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 2; i + 4 < v.byteLength && v.getUint8(i) === 0xff;) {
    const len = v.getUint16(i + 2);
    if (v.getUint8(i + 1) === 0xe1 && v.getUint32(i + 4) === 0x45786966) {
      const t = i + 10;
      const le = v.getUint16(t) === 0x4949;
      const dir = t + v.getUint32(t + 4, le);
      for (let n = 0; n < v.getUint16(dir, le); n++) {
        const at = dir + 2 + n * 12;
        if (v.getUint16(at, le) === 0x0112) return v.getUint16(at + 8, le) > 1;
      }
    }
    i += 2 + len;
  }
  return false;
}

/** PNG ve düz JPEG aynen kullanılır; diğer biçimler (WebP, GIF, BMP…) PNG'ye çevrilir. */
async function readImage(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50;
  let turned = false;
  try { turned = jpeg && isTurned(bytes); } catch { turned = true; }
  if (png || (jpeg && !turned)) return bytes;
  const bmp = await createImageBitmap(file).catch(() => { throw new Error(t("err.imageType")); });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext("2d").drawImage(bmp, 0, 0);
  const blob = await c.convertToBlob(jpeg ? { type: "image/jpeg", quality: 0.95 } : { type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Kâğıt zemini saydam yapar ve kenar boşluklarını keser. Zemin bölge bölge ölçülür:
 * telefonla çekilen fotoğrafta kâğıdın bir yanı daha karanlık olabilir.
 */
function cleanPaper({ data, width: W, height: H }) {
  const N = 12;
  const [cw, ch] = [W / N, H / N];
  const paper = [];
  for (let gy = 0; gy < N; gy++) for (let gx = 0; gx < N; gx++) {
    const list = [];
    for (let y = Math.floor(gy * ch); y < (gy + 1) * ch && y < H; y += 2) for (let x = Math.floor(gx * cw); x < (gx + 1) * cw && x < W; x += 2) {
      const i = (y * W + x) * 4;
      list.push([data[i], data[i + 1], data[i + 2]]);
    }
    list.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
    paper.push(list[Math.floor(list.length * 0.8)] ?? [255, 255, 255]);
  }
  // Mürekkeple dolu bölgenin zemini komşularının en açığıdır
  const light = (c) => c[0] + c[1] + c[2];
  const best = paper.map((_, n) => {
    let top = paper[n];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const [x, y] = [(n % N) + dx, Math.floor(n / N) + dy];
      if (x >= 0 && x < N && y >= 0 && y < N && light(paper[y * N + x]) > light(top)) top = paper[y * N + x];
    }
    return top;
  });
  const box = [W, H, -1, -1];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(N - 1, Math.max(0, x / cw - 0.5));
    const fy = Math.min(N - 1, Math.max(0, y / ch - 0.5));
    const [x0, y0] = [Math.floor(fx), Math.floor(fy)];
    const [x1, y1] = [Math.min(N - 1, x0 + 1), Math.min(N - 1, y0 + 1)];
    const [kx, ky] = [fx - x0, fy - y0];
    const i = (y * W + x) * 4;
    const rate = [0, 1, 2].map((c) => {
      const top = best[y0 * N + x0][c] * (1 - kx) + best[y0 * N + x1][c] * kx;
      const low = best[y1 * N + x0][c] * (1 - kx) + best[y1 * N + x1][c] * kx;
      return Math.min(1, data[i + c] / Math.max(1, top * (1 - ky) + low * ky));
    });
    const a = Math.min(1, Math.max(0, (1 - Math.min(...rate) - 0.14) / 0.3));
    for (let c = 0; c < 3; c++) data[i + c] = a ? Math.max(0, Math.min(255, 255 * (rate[c] - 1 + a) / a)) : 0;
    data[i + 3] = Math.round(a * 255);
    if (a > 0.3) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  }
  return box[2] < 0 ? null : box;
}

async function stampPng(file, clean) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error(t("err.imageType")); });
  const f = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * f)), Math.max(1, Math.round(bmp.height * f)));
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, c.width, c.height);
  let out = c;
  if (clean) {
    const px = g.getImageData(0, 0, c.width, c.height);
    let see = false; // zemini zaten saydam olan resme dokunulmaz
    for (let i = 3; i < px.data.length && !see; i += 4) see = px.data[i] < 200;
    const box = see ? null : cleanPaper(px);
    if (box) {
      const pad = 6;
      const [x0, y0] = [Math.max(0, box[0] - pad), Math.max(0, box[1] - pad)];
      out = new OffscreenCanvas(Math.min(c.width, box[2] + pad + 1) - x0, Math.min(c.height, box[3] + pad + 1) - y0);
      out.getContext("2d").putImageData(px, -x0, -y0);
    }
  }
  return new Uint8Array(await (await out.convertToBlob({ type: "image/png" })).arrayBuffer());
}
