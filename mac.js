// Windows'ta Mac paketi üretir: resmi Electron zip'i kopyalanır, içine uygulama konur.
// Uygulama dosyaları iki sistemde aynıdır; build.js'in ürettiği app.asar kullanılır.
// Zip kayıtları olduğu gibi aktarıldığı için Mac'in sembolik bağları ve çalıştırma izinleri korunur.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { downloadArtifact } from "@electron/get";

const root = import.meta.dirname;
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const electron = JSON.parse(fs.readFileSync(path.join(root, "node_modules/electron/package.json"), "utf8")).version;
const APP = "PDF Editor.app";

function* entries(zip) {
  let end = zip.length - 22;
  while (zip.readUInt32LE(end) !== 0x06054b50) end--;
  let p = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const [nameLen, extraLen, noteLen] = [28, 30, 32].map((o) => zip.readUInt16LE(p + o));
    const local = zip.readUInt32LE(p + 42);
    const data = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    yield {
      name: zip.toString("utf8", p + 46, p + 46 + nameLen), madeBy: zip.readUInt16LE(p + 4),
      method: zip.readUInt16LE(p + 10), time: zip.readUInt32LE(p + 12), crc: zip.readUInt32LE(p + 16),
      size: zip.readUInt32LE(p + 24), attrs: zip.readUInt32LE(p + 38),
      data: zip.subarray(data, data + zip.readUInt32LE(p + 20)),
    };
    p += 46 + nameLen + extraLen + noteLen;
  }
}

const file = (name, content, like) => ({
  ...like, name, method: 8, crc: zlib.crc32(content), size: content.length, data: zlib.deflateRawSync(content),
});

function writeZip(target, list) {
  const fd = fs.openSync(target, "w");
  const central = [];
  let pos = 0;
  const put = (b) => { fs.writeSync(fd, b); pos += b.length; };
  for (const e of list) {
    const name = Buffer.from(e.name, "utf8");
    const common = Buffer.alloc(26); // sürümden ek alan uzunluğuna kadar ortak kısım
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x800, 2); // adlar UTF-8
    common.writeUInt16LE(e.method, 4);
    common.writeUInt32LE(e.time, 6);
    common.writeUInt32LE(e.crc, 10);
    common.writeUInt32LE(e.data.length, 14);
    common.writeUInt32LE(e.size, 18);
    common.writeUInt16LE(name.length, 22);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(e.madeBy, 4);
    common.copy(head, 6);
    head.writeUInt32LE(e.attrs, 38);
    head.writeUInt32LE(pos, 42);
    central.push(head, name);
    put(Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, name]));
    put(e.data);
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(list.length, 8);
  end.writeUInt16LE(list.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(pos, 16);
  put(dir);
  put(end);
  fs.closeSync(fd);
}

function editPlist(xml) {
  const set = (key, value) => {
    const re = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*`);
    xml = re.test(xml) ? xml.replace(re, `$1${value}`)
      : xml.replace(/<\/dict>\s*<\/plist>\s*$/, `<key>${key}</key><string>${value}</string></dict></plist>`);
  };
  set("CFBundleName", pkg.productName);
  set("CFBundleDisplayName", pkg.productName);
  set("CFBundleIdentifier", "local.pdfeditor.app");
  set("CFBundleShortVersionString", pkg.version);
  set("CFBundleVersion", pkg.version);
  if (xml.includes("CFBundleDocumentTypes")) throw new Error("Info.plist beklenenden farklı");
  return xml.replace(/<\/dict>\s*<\/plist>\s*$/, `<key>CFBundleDocumentTypes</key><array><dict>
<key>CFBundleTypeName</key><string>PDF</string><key>CFBundleTypeRole</key><string>Editor</string>
<key>LSHandlerRank</key><string>Alternate</string>
<key>LSItemContentTypes</key><array><string>com.adobe.pdf</string></array>
</dict></array></dict></plist>\n`);
}

const NOTE = `PDF Editor ${pkg.version} - Mac kurulumu

1. "PDF Editor" uygulamasını Uygulamalar (Applications) klasörüne sürükleyin.
2. Terminal'i açın, şu satırı yapıştırıp Enter'a basın (her kurulumdan ve güncellemeden sonra):

xattr -cr "/Applications/PDF Editor.app" && codesign --force --deep --sign - "/Applications/PDF Editor.app"

3. PDF Editor'ı açın.

Güncelleme: Önce PDF Editor'dan çıkın (Cmd+Q). 1. adımda "Değiştir"i seçin, sonra 2. adımı yineleyin. Ayarlarınız kalır.

2. adım neden gerekli: Uygulama Apple'ın ücretli geliştirici imzasını taşımıyor.
Bu satır yalnızca bu uygulamanın indirme işaretini kaldırır ve onu sizin Mac'inizde imzalar.

---

PDF Editor ${pkg.version} - Installing on a Mac

1. Drag "PDF Editor" into the Applications folder.
2. Open Terminal, paste the line above that starts with "xattr" and press Enter (after every installation and update).
3. Open PDF Editor.

Updating: quit PDF Editor first (Cmd+Q). Choose "Replace" in step 1, then repeat step 2. Your settings stay.

Step 2 is needed because the app doesn't carry Apple's paid developer signature.
The line only removes this app's download mark and signs it on your own Mac.
`;

const asar = fs.readFileSync(path.join(root, "dist/PDF Editor-win32-x64/resources/app.asar"));
fs.mkdirSync(path.join(root, "mac"), { recursive: true });
await Promise.all([["arm64", "Apple-Silicon"], ["x64", "Intel"]].map(async ([arch, label]) => {
  const zip = fs.readFileSync(await downloadArtifact({ version: electron, platform: "darwin", arch, artifactName: "electron" }));
  const out = [];
  for (const e of entries(zip)) {
    if (!e.name.startsWith("Electron.app/") || e.name.endsWith("/default_app.asar")) continue;
    const name = e.name.replace("Electron.app", APP);
    if (e.name === "Electron.app/Contents/Info.plist") {
      const xml = (e.method ? zlib.inflateRawSync(e.data) : e.data).toString("utf8");
      out.push(file(name, Buffer.from(editPlist(xml)), e));
      out.push(file(`${APP}/Contents/Resources/app.asar`, asar, e));
      for (const name of ["LICENSE", "THIRD-PARTY.txt"]) out.push(file(`${APP}/Contents/Resources/${name}`, fs.readFileSync(path.join(root, name)), e));
      for (const [from, to] of [["LICENSE", "LICENSE.electron.txt"], ["LICENSES.chromium.html", "LICENSES.chromium.html"]])
        out.push(file(`${APP}/Contents/Resources/${to}`, fs.readFileSync(path.join(root, "dist/PDF Editor-win32-x64", from)), e));
      out.push(file("ÖNCE BENİ OKU - README.txt", Buffer.from(NOTE), e));
    } else if (e.name === "Electron.app/Contents/Resources/electron.icns") {
      out.push(file(name, fs.readFileSync(path.join(root, "assets/icon.icns")), e));
    } else out.push({ ...e, name });
  }
  const target = path.join(root, "mac", `PDF-Editor-${pkg.version}-Mac-${label}.zip`);
  writeZip(target, out);
  console.log(path.basename(target), out.length, "dosya", fs.statSync(target).size);
}));
