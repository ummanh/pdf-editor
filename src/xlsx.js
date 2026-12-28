// Küçük Excel (.xlsx) okuyucu ve yazıcı: tek sayfa, metin ve sayı hücreleri.
import zlib from "../zlib.js";
import { UserError } from "./errors.js";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, "");
const unesc = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) =>
  (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[n] ?? m));

function zip(files) {
  const parts = [];
  const central = [];
  let pos = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packed = zlib.deflateRawSync(data);
    const common = Buffer.alloc(26); // sürüm … ek alan uzunluğu
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(8, 4);
    common.writeUInt32LE(0x5a210000, 6);
    common.writeUInt32LE(zlib.crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    common.copy(head, 6);
    head.writeUInt32LE(pos, 42);
    central.push(head, Buffer.from(name));
    const local = [Buffer.from("PK\x03\x04", "latin1"), common, Buffer.from(name), packed];
    parts.push(...local);
    pos += local.reduce((n, b) => n + b.length, 0);
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(pos, 16);
  return Buffer.concat([...parts, dir, end]);
}

function unzip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new UserError("err.excel");
  const files = new Map();
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const len = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const at = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(at, at + buf.readUInt32LE(p + 20));
    const method = buf.readUInt16LE(p + 10);
    files.set(buf.toString("utf8", p + 46, p + 46 + len), () => (method ? zlib.inflateRawSync(data, { maxOutputLength: 200e6 }) : data).toString("utf8"));
    p += 46 + len + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}

const column = (i) => (i >= 26 ? column(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

/** rows: hücre dizileri; hücre: metin, {value, format} veya null. İlk satır başlıktır. widths: sütun genişlikleri. */
export function writeXlsx(rows, name, widths = []) {
  const formats = [...new Set(rows.flat().flatMap((c) => (c?.format ? [c.format] : [])))];
  const cell = (c, r, i) => {
    const ref = `${column(i)}${r + 1}`;
    if (c === null || c === undefined || c === "") return "";
    if (typeof c === "object") return `<c r="${ref}" s="${2 + formats.indexOf(c.format)}"><v>${c.value}</v></c>`;
    return `<c r="${ref}" s="${r ? 0 : 1}" t="inlineStr"><is><t xml:space="preserve">${esc(c)}</t></is></c>`;
  };
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pack = "http://schemas.openxmlformats.org/package/2006";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  return zip({
    "[Content_Types].xml": `${xml}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`,
    "_rels/.rels": `${xml}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${xml}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="${esc(name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${xml}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${xml}<styleSheet xmlns="${main}">${formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join("")}</numFmts>` : ""}<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE9FF"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${2 + formats.length}"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>${formats.map((_, i) => `<xf numFmtId="${164 + i}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join("")}</cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `${xml}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : ""}<sheetData>${rows.map((r, n) => `<row r="${n + 1}">${r.map((c, i) => cell(c, n, i)).join("")}</row>`).join("")}</sheetData></worksheet>`,
  });
}

/** İlk sayfanın satırları: metin, sayı veya null içeren diziler. */
export function readXlsx(bytes) {
  try {
    const files = unzip(Buffer.from(bytes));
    const attr = (tag, name) => new RegExp(`\\s${name}=["']([^"']*)["']`).exec(tag)?.[1];
    // Bazı programlar etiketlere ad alanı öneki koyar (<x:row>)
    const get = (f) => files.get(f)?.().replace(/<(\/?)\w+:(?=\w)/g, "<$1");
    const first = attr(/<sheet\s[^>]*>/.exec(get("xl/workbook.xml"))[0], "\\w+:id");
    const link = get("xl/_rels/workbook.xml.rels").match(/<Relationship\s[^>]*>/g).find((r) => attr(r, "Id") === first);
    const target = attr(link, "Target");
    const sheet = get(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    const words = (s) => [...s.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join("");
    const shared = [...(get("xl/sharedStrings.xml") ?? "").matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => words(m[1] ?? ""));
    const rows = [];
    for (const [, body] of sheet.matchAll(/<row(?:\s[^>]*[^/])?>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const [, head, inner = ""] of body.matchAll(/<c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(head, "r");
        const at = ref ? [...ref.replace(/\d/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : row.length;
        const kind = attr(head, "t");
        const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        while (row.length < at) row.push(null);
        row[at] = kind === "inlineStr" ? words(inner) : v === undefined || kind === "e" ? null
          : kind === "s" ? shared[+v] ?? null : kind === "str" ? unesc(v) : Number(v);
      }
      rows.push(row);
    }
    return rows;
  } catch (e) {
    throw e instanceof UserError ? e : new UserError("err.excel");
  }
}
