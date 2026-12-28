// Telefon (tarayıcı) sürümünü dist/web klasörüne hazırlar: npm run web
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { LANGS } from "../src/i18n.js";
import { CURRENCIES } from "../src/prices.js";

const root = path.join(import.meta.dirname, "..");
const out = path.join(root, "dist", "web");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n");
const files = new Map(); // yayındaki yol → içerik

const put = (to, content) => files.set(to, Buffer.from(content));
const copy = (from, to) => files.set(to, fs.readFileSync(path.join(root, from)));

/** Betiği ve içe aktardıklarını ekler; web/ altındakiler köke, src/ altındakiler src/ içine gider. */
function script(from) {
  const place = (f) => (f === "web/fonts.js" ? "src/fonts.js" : f.replace(/^web\//, ""));
  const NODE = { mupdf: "mupdf/mupdf.js", fflate: "fflate.js" };
  const to = place(from);
  if (files.has(to)) return;
  files.set(to, null);
  const link = (target) => {
    const r = path.posix.relative(path.posix.dirname(to), target);
    return r.startsWith(".") ? r : `./${r}`;
  };
  put(to, read(from).replace(/^(import "|(?:import|export)\b[^;"]*? from ")([^"]+)(";)/gm, (_, a, name, b) => {
    if (NODE[name]) return a + link(NODE[name]) + b;
    if (name === "node:zlib") { script("web/zlib.js"); return a + link("zlib.js") + b; }
    if (!name.startsWith(".")) throw new Error(`${from}: ${name} tarayıcıda yok`);
    let file = path.posix.join(from === "web/fonts.js" ? "src" : path.posix.dirname(from), name);
    if (file === "src/fonts.js") file = "web/fonts.js";
    script(file);
    return a + link(place(file)) + b;
  }));
}

script("web/worker.js");
script("src/words.js");
for (const f of ["app.js", "tools.js", "style.css", "manifest.webmanifest"]) put(f, read(`web/${f}`));
for (const f of ["pictures.js", "dialogs.js"]) put(f, read(`src/${f}`));
// Ortak pencereler bilgisayar sürümünün sayfasından alınır
const desktop = read("src/index.html");
put("index.html", read("web/index.html").replace(/<!-- ortak: (\w+) -->/g, (_, id) => {
  const found = new RegExp(`^( *)<(dialog|div) id="${id}"[\\s\\S]*?(?:^\\1</\\2>|</form></dialog>)`, "m").exec(desktop);
  if (!found) throw new Error(`${id} yok`);
  return found[0];
}));
copy("node_modules/fflate/esm/browser.js", "fflate.js");
for (const f of ["mupdf.js", "mupdf-wasm.js", "mupdf-wasm.wasm"]) copy(`node_modules/mupdf/dist/${f}`, `mupdf/${f}`);
for (const f of ["192", "512", "maskable", "apple"]) copy(`web/icons/${f}.png`, `icons/${f}.png`);
copy("assets/logo.svg", "icons/logo.svg");

const FONTS = ["arimo", "tinos", "cousine", "carlito"];
for (const id of FONTS) {
  const name = id[0].toUpperCase() + id.slice(1);
  for (const [style, dir] of [["Regular", "400Regular"], ["Italic", "400Regular_Italic"], ["Bold", "700Bold"], ["BoldItalic", "700Bold_Italic"]])
    copy(`node_modules/@expo-google-fonts/${id}/${dir}/${name}_${dir}.ttf`, `fonts/${name}-${style}.ttf`);
}

const extra = JSON.parse(read("web/texts.json"));
const words = (id) => JSON.parse(read(`src/lang/${id}.json`));
for (const { id } of LANGS) put(`lang/${id}.json`, JSON.stringify({ ...words("en"), ...extra.en, ...words(id), ...extra[id] }));
const { version } = JSON.parse(read("package.json"));
put("lang/list.json", JSON.stringify({ version, langs: LANGS, currencies: Object.keys(CURRENCIES) }));

// Yazı tanıma: baştan indirilmez, sw.js ilk kullanımda saklar
copy("node_modules/tesseract.js/dist/tesseract.esm.min.js", "ocr/tesseract.js");
copy("node_modules/tesseract.js/dist/worker.min.js", "ocr/worker.js");
for (const f of ["", "-simd", "-relaxedsimd"]) copy(`node_modules/tesseract.js-core/tesseract-core${f}-lstm.wasm.js`, `ocr/tesseract-core${f}-lstm.wasm.js`);
for (const { ocr } of LANGS) copy(`assets/ocr/${ocr}.traineddata.gz`, `ocr/${ocr}.traineddata.gz`);
const mupdf = JSON.parse(read("node_modules/mupdf/package.json"));
const line = "=".repeat(78);
put("licenses.txt", `PDF Editor ${version} (web)
Copyright (C) 2026 PDF Editor authors
Source code: https://github.com/ummanh/pdf-editor

Includes: MuPDF.js ${mupdf.version} (AGPL-3.0-or-later, https://github.com/ArtifexSoftware/mupdf.js),
fonts Arimo, Tinos, Cousine and Carlito, fflate, Tesseract.js and Tesseract language data (licences below).

${line}\nPDF Editor and MuPDF.js: GNU AGPL 3.0 or later\n${line}\n\n${read("LICENSE")}
${["fflate", "tesseract.js", "tesseract.js-core"].map((id) => `${line}\n${id}\n${line}\n\n${read(`node_modules/${id}/${fs.readdirSync(path.join(root, "node_modules", id)).find((f) => /^licen[sc]e/i.test(f))}`)}`).join("\n")}
${FONTS.map((id) => `${line}\n${id}\n${line}\n\n${read(`node_modules/@expo-google-fonts/${id}/LICENSE_FONT`)}`).join("\n")}`);

const hash = createHash("sha256");
for (const [name, data] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) hash.update(name).update(data);
const ocr = createHash("sha256");
for (const [name, data] of files) if (name.startsWith("ocr/")) ocr.update(data);
put("sw.js", read("web/sw.js").replace("__OCR__", ocr.digest("hex").slice(0, 10)).replace("__VERSION__", `${version}-${hash.digest("hex").slice(0, 10)}`)
  .replace("__FILES__", JSON.stringify(["./", ...[...files.keys()].filter((f) => f !== "index.html" && !f.startsWith("ocr/"))])));
put(".nojekyll", "");

fs.rmSync(out, { recursive: true, force: true });
for (const [name, data] of files) {
  fs.mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
  fs.writeFileSync(path.join(out, name), data);
}
const size = [...files.values()].reduce((n, d) => n + d.length, 0);
console.log(`dist/web: ${files.size} dosya, ${(size / 1e6).toFixed(1)} MB`);
