// Belgenin ilk hali ile şimdiki hali arasındaki yazı farkları.
import { lines } from "./sheet.js";

const overlap = (a, b) => Math.min(a.bbox[2], b.bbox[2]) - Math.max(a.bbox[0], b.bbox[0]) > -2;
const midX = (s) => (s.bbox[0] + s.bbox[2]) / 2;

/** Aynı satırın iki hali: aynı kalanlar, değişenler, silinen ve eklenenler */
function pairLine(a, b) {
  const old = [...a.segs];
  const now = [...b.segs];
  const changed = [];
  const take = (test) => {
    for (const s of [...old]) {
      const m = now.filter((n) => test(s, n)).sort((x, y) => Math.abs(midX(x) - midX(s)) - Math.abs(midX(y) - midX(s)))[0];
      if (!m) continue;
      old.splice(old.indexOf(s), 1);
      now.splice(now.indexOf(m), 1);
      if (s.text !== m.text) changed.push({ from: s.text, to: m.text, y: m.bbox[1] });
    }
  };
  take((s, n) => s.text === n.text);
  take(overlap);
  return { changed, old, now, cost: changed.length + old.length + now.length + Math.min(0.5, Math.abs(a.y - b.y) / 2000) };
}

/** [{from, to}] yukarıdan aşağıya; from null: eklendi, to null: silindi. Yalnızca yeri değişen yazılar sayılmaz. */
export function diffPage(before, after) {
  const A = lines(before);
  const B = lines(after);
  const cost = Array.from({ length: A.length + 1 }, () => new Float64Array(B.length + 1));
  const same = (i, j) => pairLine(A[i], B[j]);
  for (let i = A.length; i >= 0; i--) for (let j = B.length; j >= 0; j--) {
    if (i === A.length && j === B.length) continue;
    let best = Infinity;
    if (i < A.length) best = Math.min(best, cost[i + 1][j] + A[i].segs.length);
    if (j < B.length) best = Math.min(best, cost[i][j + 1] + B[j].segs.length);
    if (i < A.length && j < B.length && cost[i + 1][j + 1] < best) best = Math.min(best, cost[i + 1][j + 1] + same(i, j).cost);
    cost[i][j] = best;
  }
  const changed = [];
  const old = [];
  const now = [];
  for (let i = 0, j = 0; i < A.length || j < B.length;) {
    if (i < A.length && j < B.length) {
      const p = same(i, j);
      if (Math.abs(cost[i][j] - cost[i + 1][j + 1] - p.cost) < 1e-9) {
        changed.push(...p.changed); old.push(...p.old); now.push(...p.now);
        i++; j++;
        continue;
      }
    }
    if (i < A.length && Math.abs(cost[i][j] - cost[i + 1][j] - A[i].segs.length) < 1e-9) old.push(...A[i++].segs);
    else now.push(...B[j++].segs);
  }
  // Sayfanın başka yerine taşınanlar
  for (const s of [...old]) {
    const at = now.findIndex((n) => n.text === s.text);
    if (at < 0) continue;
    now.splice(at, 1);
    old.splice(old.indexOf(s), 1);
  }
  return [...changed, ...old.map((s) => ({ from: s.text, to: null, y: s.bbox[1] })), ...now.map((s) => ({ from: null, to: s.text, y: s.bbox[1] }))]
    .sort((a, b) => a.y - b.y).map(({ from, to }) => ({ from, to }));
}
