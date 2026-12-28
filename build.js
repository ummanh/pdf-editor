// Komut satırı yerine buradan: cmd.exe "^" işaretini yuttuğu için ignore kalıpları bozuluyordu.
import { packager } from "@electron/packager";
import fs from "node:fs";
import { writeLicenses } from "./licenses.js";

writeLicenses();

const [out] = await packager({
  dir: import.meta.dirname, name: "PDF Editor", platform: "win32", arch: "x64",
  out: "dist", overwrite: true, icon: "assets/icon.ico", extraResource: ["LICENSE", "THIRD-PARTY.txt"], ignore: [
    /^\/(dist|test|setup|mac|installer|web)($|\/)/, /^\/((build|mac|licenses)\.js|LICENSE|THIRD-PARTY\.txt|README\.md|\.gitignore|icons\.cjs|setup\.json|installer\.nsh|YAPILACAKLAR\.md)$/, /^\/assets\/[^/]+\.(svg|ico|icns|bmp)$/,
    // Yazı tanıma motorunun yalnızca Node'un kullandığı dosyaları gerekir
    /^\/node_modules\/tesseract\.js\/(dist|docs|examples|benchmarks|tests|scripts)($|\/)/,
    /^\/node_modules\/tesseract\.js-core\/(?!(index\.js|package\.json|LICENSE|tesseract-core(-simd|-relaxedsimd)?\.(js|wasm))$)./,
  ],
});
if (!fs.statSync(`${out}/resources/app.asar`).size) throw new Error("Paket boş");
console.log(out);
