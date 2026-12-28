// Programla dağıtılan açık kaynak parçaların listesini ve lisans metinlerini THIRD-PARTY.txt'ye yazar (build.js çağırır).
import fs from "node:fs";
import path from "node:path";

const root = import.meta.dirname;
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const line = "=".repeat(78);

/** package.json'daki bağımlılıklar ve onların bağımlılıkları */
function modules() {
  const found = new Map();
  const add = (name) => {
    if (found.has(name)) return;
    const pkg = read(`node_modules/${name}/package.json`);
    found.set(name, pkg);
    Object.keys(pkg.dependencies ?? {}).forEach(add);
  };
  Object.keys(read("package.json").dependencies).forEach(add);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const MIT = (holder) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

function text(pkg) {
  const dir = path.join(root, "node_modules", pkg.name);
  const file = fs.readdirSync(dir).find((f) => /^(licen[sc]e|copying)/i.test(f));
  if (file) return fs.readFileSync(path.join(dir, file), "utf8").trim();
  if (pkg.license === "MIT") return MIT((pkg.author?.name ?? pkg.author ?? pkg.name).replace(/\s*<.*>/, ""));
  throw new Error(`Lisans metni yok: ${pkg.name}`);
}

export function writeLicenses() {
  const app = read("package.json");
  const electron = read("node_modules/electron/package.json").version;
  const mupdf = read("node_modules/mupdf/package.json").version;
  const list = modules();
  const parts = [`PDF Editor ${app.version}
Copyright (C) 2026 PDF Editor authors

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU Affero General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any
later version. It is distributed WITHOUT ANY WARRANTY; without even the implied
warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.

The full licence text is in the file LICENSE next to this file. The source code
is available on the page where the program is published.

${line}
INCLUDED SOFTWARE
${line}

${list.map((p) => `${p.name} ${p.version} - ${p.license}`).join("\n")}
Electron ${electron} - MIT (includes Chromium, Node.js and FFmpeg; see LICENSES.chromium.html)
Tesseract OCR language data (tessdata_best) - Apache-2.0
NSIS installer files - zlib/libpng licence (Windows installer only)

Source code of the parts that must be offered in source form:
MuPDF.js ${mupdf}: https://github.com/ArtifexSoftware/mupdf.js
Electron ${electron}: https://github.com/electron/electron/tree/v${electron}
Tesseract language data: https://github.com/tesseract-ocr/tessdata_best

MuPDF also contains FreeType, HarfBuzz, libjpeg, OpenJPEG, jbig2dec, Little CMS,
zlib and other libraries and fonts; their notices are in the MuPDF source code.`];
  for (const p of list) parts.push(`${line}\n${p.name} ${p.version}\n${line}\n\n${text(p)}`);
  fs.writeFileSync(path.join(root, "THIRD-PARTY.txt"), parts.join("\n\n").replace(/\r\n/g, "\n") + "\n");
}
