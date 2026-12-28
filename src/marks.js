// Bütün sayfalara konan filigran, logo ve sayfa numarası. Çizim komutları işaretlenir;
// böylece yenisi eskisinin yerine geçer ve sonradan kaldırılabilir.
import * as mupdf from "../mupdf/mupdf.js";
import { fmt, pageStream } from "./content.js";

export const MARK_FONT = "PEdMark"; // bu yazı tipiyle yazılanlar düzenlenebilir yazı sayılmaz
const TAGS = { text: "PEdText", logo: "PEdLogo", number: "PEdNum" };
const EDGE = 24;

const block = (tag) => new RegExp(String.raw`/${tag} BMC[\s\S]*?\bEMC\b[ \t]*\n?`, "g");
export const wrapMark = (kind, ops) => `/${TAGS[kind]} BMC ${ops.trim()} EMC\n`;

/** İşaretli çizimleri siler; bir şey silindiyse true. */
export function clearMarks(doc, page, kinds) {
  const text = pageStream(page);
  const out = kinds.reduce((t, k) => t.replace(block(TAGS[k]), ""), text);
  if (out === text) return false;
  page.getObject().put("Contents", doc.addStream(Buffer.from(out, "latin1"), {}));
  return true;
}

export function markKinds(page) {
  const text = pageStream(page);
  return Object.keys(TAGS).filter((k) => text.includes(`/${TAGS[k]} BMC`));
}

/** w×h kutusunun sayfadaki yeri. pos: "center" veya "top-left" … "bottom-right" */
export function place([, , W, H], w, h, pos) {
  const x = pos.endsWith("left") ? EDGE : pos.endsWith("right") ? W - EDGE - w : (W - w) / 2;
  const y = pos.startsWith("top") ? EDGE : pos.startsWith("bottom") ? H - EDGE - h : (H - h) / 2;
  return [x, y];
}

/** Sayfanın kaynak sözlüğüne ekler ve adını döndürür. */
function resource(doc, page, group, prefix, ref) {
  const obj = page.getObject();
  let res = obj.getInheritable("Resources");
  if (!res.isDictionary()) obj.put("Resources", (res = doc.newDictionary()));
  let dict = res.get(group);
  if (!dict.isDictionary()) res.put(group, (dict = doc.newDictionary()));
  const name = `${prefix}${ref.asIndirect()}`;
  dict.put(name, ref);
  return name;
}

export const opacityState = (doc, value) => doc.addObject({ Type: doc.newName("ExtGState"), ca: value, CA: value });
export const withOpacity = (doc, page, state, ops) => `q /${resource(doc, page, "ExtGState", "PEdG", state)} gs ${ops.trim()} Q`;

export function drawImage(doc, page, ref, [x, y, w, h]) {
  const m = mupdf.Matrix.concat([w, 0, 0, -h, x, y + h], mupdf.Matrix.invert(page.getTransform()));
  return `q ${fmt(m)} cm /${resource(doc, page, "XObject", "PEdI", ref)} Do Q`;
}
