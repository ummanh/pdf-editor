// Fiyat tablosu ile Excel arasında eşleme. PDF'te tablo olmadığı için satırlar yazıların yerinden bulunur.
import { hasPrice, onePrice, priceLike } from "./prices.js";

const midX = (s) => (s.bbox[0] + s.bbox[2]) / 2;
const midY = (s) => (s.bbox[1] + s.bbox[3]) / 2;
const norm = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

/** Aynı yükseklikteki yazılar, yukarıdan aşağıya ve soldan sağa */
export function lines(segs) {
  const out = [];
  for (const s of [...segs].sort((a, b) => midY(a) - midY(b))) {
    const row = out.at(-1);
    if (row && Math.abs(midY(s) - row.y) < Math.min(s.size, row.size) * 0.5) row.segs.push(s);
    else out.push({ y: midY(s), size: s.size, segs: [s] });
  }
  for (const r of out) r.segs.sort((a, b) => a.bbox[0] - b.bbox[0]);
  return out;
}

/** cols: [{label, mid, items: [{page, id}]}] → {names, rows: [{code, page, label, cells: {sütun: {id, text}}}]} */
export function readTable(pages, cols) {
  const names = [];
  for (const [i, c] of cols.entries()) {
    const base = c.label || `${i + 1}`;
    let name = base;
    for (let n = 2; names.some((x) => norm(x) === norm(name)); n++) name = `${base} (${n})`;
    names.push(name);
  }
  const colOf = new Map(cols.flatMap((c, i) => c.items.map((m) => [`${m.page}:${m.id}`, i])));
  const rows = [];
  pages.forEach((segs, page) => {
    const here = cols.map((c) => c.items.filter((m) => m.page === page).map((m) => segs[m.id].bbox[1]));
    let count = 0;
    for (const { segs: line } of lines(segs)) {
      let label = [];
      let cells = {};
      const flush = () => {
        if (Object.keys(cells).length) rows.push({ code: `${page + 1}-${++count}`, page, label: label.join(" ").replace(/\s+/g, " ").trim(), cells });
        label = [];
        cells = {};
      };
      for (const s of line) {
        let i = colOf.get(`${page}:${s.id}`);
        // Fiyat sütununda duran "***", "-" veya "Yok" gibi yazılar da hücredir
        const bare = !/[\p{L}\d]/u.test(s.text);
        if (i === undefined && label.length) {
          const at = cols.findIndex((c, k) => (bare || (here[k].length && s.bbox[1] >= Math.min(...here[k]) - 1)) && Math.abs(c.mid - midX(s)) < 12);
          if (at >= 0) i = at;
        }
        if (i === undefined && bare) continue;
        if (i === undefined) {
          if (Object.keys(cells).length) flush();
          label.push(s.text.trim());
        } else {
          if (cells[i]) flush();
          cells[i] = { id: s.id, text: s.text.trim() };
        }
      }
      flush();
    }
  });
  return { names, rows };
}

/** Excel'e yazılacak hücreler. heads: {page, item} başlık metinleri */
export function toCells({ names, rows }, heads) {
  const used = names.map((_, i) => i).filter((i) => rows.some((r) => r.cells[i]));
  const quote = (s) => (s ? `"${s.replace(/"/g, "")}"` : "");
  const value = (cell) => {
    if (!cell) return null;
    const p = onePrice(cell.text);
    return p ? { value: p.value, format: `${quote(p.before)}#,##0${p.decimals ? `.${"0".repeat(p.decimals)}` : ""}${quote(p.after)}` } : cell.text;
  };
  return {
    cells: [["#", heads.page, heads.item, ...used.map((i) => names[i])],
      ...rows.map((r) => [r.code, String(r.page + 1), r.label, ...used.map((i) => value(r.cells[i]))])],
    widths: [7, 7, Math.min(60, 4 + Math.max(10, ...rows.map((r) => r.label.length))), ...used.map((i) => Math.max(12, names[i].length + 3))],
  };
}

/**
 * Excel satırlarını PDF tablosuyla karşılaştırır.
 * changes: {page, id, label, column, from, to, why}; why doluysa kullanıcı onaylamadan yazılmaz: "label" | "big" | "twice" | "zero".
 * problems: {label, column?, why}: hiç yazılamayacaklar, "missing" | "many" | "empty" | "noCell".
 */
export function compare(sheet, { names, rows }) {
  const colAt = (row) => names.map((n) => row.findIndex((c) => typeof c === "string" && norm(c) === norm(n)));
  const head = sheet.findIndex((r) => colAt(r).some((i) => i >= 0));
  if (head < 0 || !rows.length) return null;
  const at = colAt(sheet[head]);
  const codeAt = sheet[head].findIndex((c) => c === "#");
  const body = sheet.slice(head + 1).filter((r) => r.some((c) => c !== null && c !== ""));
  const byLabel = Map.groupBy(rows, (r) => norm(r.label));
  // Ürün adı sütunu: PDF'teki adlarla en çok eşleşen
  const width = Math.max(0, ...body.map((r) => r.length));
  const score = Array.from({ length: width }, (_, i) => (at.includes(i) || i === codeAt ? -1 : body.filter((r) => r[i] && byLabel.has(norm(r[i]))).length));
  const labelAt = score.indexOf(Math.max(...score));
  if (labelAt < 0 || score[labelAt] < 1) return null;

  const changes = [];
  const problems = [];
  for (const r of body) {
    const label = String(r[labelAt] ?? "").trim();
    const coded = codeAt < 0 ? null : rows.find((x) => x.code === String(r[codeAt] ?? "").trim());
    const same = byLabel.get(norm(label)) ?? [];
    let row = coded && norm(coded.label) === norm(label) ? coded : same.length === 1 ? same[0] : null;
    let why = null;
    if (!row && same.length > 1) { problems.push({ label, why: "many" }); continue; }
    if (!row && coded) { row = coded; why = "label"; }
    if (!row) { problems.push({ label: label || String(r[codeAt] ?? ""), why: "missing" }); continue; }
    at.forEach((i, col) => {
      if (i < 0) return;
      const cell = row.cells[col];
      const given = typeof r[i] === "string" ? r[i].trim() : r[i] ?? "";
      if (!cell) { if (given !== "") problems.push({ label, column: names[col], why: "noCell" }); return; }
      if (given === "") { problems.push({ label, column: names[col], why: "empty" }); return; }
      const old = onePrice(cell.text);
      const typed = typeof given === "number" ? given : onePrice(given)?.value;
      let to = String(given);
      if (typed !== undefined && old) {
        if (Math.abs(typed - old.value) < 1e-9 && (typeof given === "number" || old.before + old.after === onePrice(given).before + onePrice(given).after || !hasPrice(given))) return;
        if (typeof given === "number" || !hasPrice(given)) to = priceLike(old, typed);
      } else if (typeof given === "number") {
        // "***" yerine sayı yazılmış: biçim aynı satırdaki veya sütundaki fiyattan alınır
        const like = [...Object.values(row.cells), ...rows.map((x) => x.cells[col]).filter(Boolean)].map((c) => onePrice(c.text)).find((p) => p && p.before + p.after);
        if (like) to = priceLike(like, given);
      }
      if (to === cell.text) return;
      const jump = typed !== undefined && old?.value ? typed / old.value : 1;
      changes.push({
        page: row.page, id: cell.id, label: row.label, column: names[col], from: cell.text, to,
        why: why ?? (typed !== undefined && typed <= 0 ? "zero" : jump > 2 || jump < 0.5 ? "big" : null),
      });
    });
  }
  // Aynı hücreye iki farklı fiyat gelirse hangisinin doğru olduğu bilinemez
  for (const list of Map.groupBy(changes, (c) => `${c.page}:${c.id}`).values()) if (list.length > 1) for (const c of list) c.why = "twice";
  return { changes, problems };
}
