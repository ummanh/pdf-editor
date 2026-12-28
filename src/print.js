// Yazdırma: sayfalar 200 dpi görüntü olarak gizli bir pencereye konur ve sistemin yazdırma penceresi açılır.
import { BrowserWindow } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { UserError } from "./errors.js";

export async function printWindow(editor, dir, onProgress = () => {}) {
  const sizes = editor.pages();
  const wide = sizes[0].width > sizes[0].height;
  fs.mkdirSync(dir, { recursive: true });
  let body = "";
  for (let i = 0; i < sizes.length; i++) {
    // Yönü ilk sayfadan farklı olanlar kâğıda sığsın diye çevrilir
    const turn = sizes[i].width > sizes[i].height === wide ? 0 : 90;
    const scale = Math.min(200 / 72, 5000 / Math.max(sizes[i].width, sizes[i].height));
    fs.writeFileSync(path.join(dir, `${i}.png`), editor.render(i, scale, turn));
    body += `<div><img src="${i}.png"></div>`;
    onProgress((i + 1) / sizes.length);
    await new Promise(setImmediate);
  }
  const html = path.join(dir, "print.html");
  fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>
@page { margin: 0 } body { margin: 0 }
div { width: 100vw; height: 100vh; overflow: hidden; break-inside: avoid } div + div { break-before: page }
img { width: 100%; height: 100%; object-fit: contain; display: block }</style>${body}`);
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: true, sandbox: true } });
  await win.loadURL(pathToFileURL(html).href);
  await win.webContents.executeJavaScript("Promise.all([...document.images].map((i) => i.decode())).then(() => true)");
  return { win, landscape: wide };
}

export async function printDocument(editor, dir, onProgress) {
  let win;
  try {
    const ready = await printWindow(editor, dir, onProgress);
    win = ready.win;
    const [ok, reason] = await new Promise((done) =>
      win.webContents.print({ silent: false, printBackground: true, landscape: ready.landscape, margins: { marginType: "none" } }, (...r) => done(r)));
    if (!ok && !/cancel/i.test(reason)) {
      console.error("print:", reason);
      throw new UserError("err.print");
    }
    return ok;
  } finally {
    win?.destroy();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
