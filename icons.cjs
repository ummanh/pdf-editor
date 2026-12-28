// assets/logo.svg'den program, kurulum, Mac ve telefon simgelerini üretir: npm run icons
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const dir = path.join(__dirname, "assets");
app.commandLine.appendSwitch("force-device-scale-factor", "1");

const logo = fs.readFileSync(path.join(dir, "logo.svg"), "utf8").replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "");
const svg = (w, h, box, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box}">${body}</svg>`;
// Küçük boylarda ince imleç kaybolur; orada kalın çizilir
const small = logo.replace(/<rect x="70"[^>]*>/, '<rect x="67" y="17" width="14" height="62" fill="#ffc42e"/>');
const win = (s) => [s, s, svg(s, s, "0 0 96 96", s <= 24 ? small : logo)];
const mac = (s) => [s, s, svg(s, s, "-11.5 -11.5 119 119", s <= 32 ? small : logo)]; // Mac simgelerinin çevresi boş bırakılır
const side = [164, 314, svg(164, 314, "0 0 164 314", `<rect width="164" height="314" fill="#1a62d6"/>
<path d="M0 214 164 150V314H0z" fill="#1553b8"/><path d="M0 268 164 222V314H0z" fill="#0f459c"/>
<g transform="translate(38 62) scale(.92)">${logo.replace(/<rect width="96"[^>]*>/, "")}</g>
<text x="82" y="190" text-anchor="middle" font-family="Segoe UI" font-weight="600" font-size="19" fill="#fff">PDF Editor</text>`)];

/** Windows simgesi: 256 piksel PNG, küçükler eski programların da okuduğu BMP */
function ico(images) {
  const parts = images.map(({ size, png, rgba }) => {
    if (size >= 256) return png;
    const head = Buffer.alloc(40);
    head.writeUInt32LE(40, 0); head.writeInt32LE(size, 4); head.writeInt32LE(size * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
    const px = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const [from, to] = [(y * size + x) * 4, ((size - 1 - y) * size + x) * 4];
      px.set([rgba[from + 2], rgba[from + 1], rgba[from], rgba[from + 3]], to);
    }
    return Buffer.concat([head, px, Buffer.alloc(Math.ceil(size / 32) * 4 * size)]);
  });
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach(({ size }, i) => {
    const o = 6 + i * 16;
    head[o] = head[o + 1] = size % 256;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(parts[i].length, o + 8); head.writeUInt32LE(at, o + 12);
    at += parts[i].length;
  });
  return Buffer.concat([head, ...parts]);
}

function icns(list) {
  const parts = list.map(([type, png]) => {
    const head = Buffer.from(`${type}0000`, "latin1");
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const body = Buffer.concat(parts);
  const head = Buffer.from("icns0000", "latin1");
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

function bmp(w, h, rgba) {
  const row = Math.ceil(w * 3 / 4) * 4;
  const b = Buffer.alloc(54 + row * h);
  b.write("BM"); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(h, 22);
  b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); b.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    b.set([rgba[i + 2], rgba[i + 1], rgba[i]], 54 + (h - 1 - y) * row + x * 3);
  }
  return b;
}

app.whenReady().then(async () => {
  const page = new BrowserWindow({ show: false });
  await page.loadURL("about:blank");
  const draw = async ([w, h, source]) => {
    const [png, rgba] = await page.webContents.executeJavaScript(`new Promise((ok, no) => {
      const i = new Image(); i.onerror = () => no(new Error("SVG")); i.onload = () => {
        const c = document.createElement("canvas"); c.width = ${w}; c.height = ${h}; const g = c.getContext("2d"); g.drawImage(i, 0, 0);
        ok([c.toDataURL().split(",")[1], ${w} < 256 ? [...g.getImageData(0, 0, ${w}, ${h}).data] : null]); };
      i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(${JSON.stringify(source)}); })`);
    return { size: w, png: Buffer.from(png, "base64"), rgba };
  };
  const windows = [];
  for (const s of [16, 20, 24, 32, 40, 48, 64, 128, 256]) windows.push(await draw(win(s)));
  fs.writeFileSync(path.join(dir, "icon.ico"), ico(windows));
  const apple = [];
  for (const [type, s] of [["icp4", 16], ["icp5", 32], ["ic11", 32], ["ic12", 64], ["ic07", 128], ["ic13", 256], ["ic08", 256], ["ic14", 512], ["ic09", 512], ["ic10", 1024]])
    apple.push([type, (await draw(mac(s))).png]);
  fs.writeFileSync(path.join(dir, "icon.icns"), icns(apple));
  fs.writeFileSync(path.join(dir, "sidebar.bmp"), bmp(164, 314, (await draw(side)).rgba));
  // Telefonda köşeleri sistem keser: zemin bütün kareyi doldurur, "maskable" simgede çevresi geniş bırakılır
  const phone = (s, box, body) => [s, s, svg(s, s, box, body)];
  const full = logo.replace(/<rect width="96"[^>]*>/, '<rect x="-48" y="-48" width="192" height="192" fill="#1a62d6"/>');
  for (const [name, source] of [["192", phone(192, "0 0 96 96", logo)], ["512", phone(512, "0 0 96 96", logo)], ["maskable", phone(512, "-16 -16 128 128", full)], ["apple", phone(180, "-4 -4 104 104", full)]])
    fs.writeFileSync(path.join(__dirname, "web", "icons", `${name}.png`), (await draw(source)).png);
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
