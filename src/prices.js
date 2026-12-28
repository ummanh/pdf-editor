// Yazı içindeki fiyatları tanır ve biçimini koruyarak değiştirir ("$1,249" → "$1,349").
const NUM = String.raw`\d{1,3}(?:[.,\u00a0 ]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d{1,2})?(?!\d)`;
const CUR = String.raw`[$€£₺₼¥₽₸₴]|(?<!\p{L})(?:USD|EUR|GBP|TRY|TL|AZN|manat|RUB|руб|KZT|тг|UAH|грн|PLN|zł)(?!\p{L})`;
const PRICE = new RegExp(`(${CUR})(\\s?)(${NUM})|(${NUM})(\\s?)(${CUR})`, "giu");
const PLAIN = new RegExp(`^(${NUM})$`);

/** Kur çevirmede seçilebilen para birimleri; listede sonra gelenler aynı paranın diğer yazılışları. */
export const CURRENCIES = {
  "₼": ["AZN", "manat"], "₺": ["TRY", "TL"], $: ["USD"], "€": ["EUR"], "£": ["GBP"], "₽": ["RUB", "руб"],
  "₸": ["KZT", "тг"], "₴": ["UAH", "грн"], "zł": ["PLN"],
};
const symbolOf = (c) => Object.keys(CURRENCIES).find((s) => [s, ...CURRENCIES[s]].some((n) => n.toLowerCase() === c.toLowerCase())) ?? c;

function parse(s) {
  const m = /[.,](\d{1,2})$/.exec(s);
  const decimals = m ? m[1].length : 0;
  const whole = m ? s.slice(0, m.index) : s;
  const group = /\d([.,\u00a0 ])\d{3}/.exec(whole)?.[1] ?? null;
  const value = Number(whole.replace(/\D/g, "") + (m ? `.${m[1]}` : ""));
  return { value, decimals, group, point: m ? s[m.index] : null };
}

function format(value, { decimals, group, point }, currency) {
  const [whole, frac] = value.toFixed(decimals).split(".");
  const english = /[$£]|USD|GBP/i.test(currency);
  const sep = group ?? (point === "," ? "." : point === "." || english ? "," : ".");
  const dot = point ?? (group === "," || (!group && (english || !currency)) ? "." : ",");
  return whole.replace(/\B(?=(\d{3})+$)/g, sep) + (frac ? dot + frac : "");
}

/** change: {mode: "add" | "percent" | "rate", amount, round: "none" | "5" | "9"} */
function compute(p, { mode, amount, round }) {
  let v = mode === "rate" ? p.value * amount : mode === "percent" ? p.value * (1 + amount / 100) : p.value + amount;
  if (round === "5") v = Math.round(v / 5) * 5;
  if (round === "9") v = Math.round((v - 9) / 10) * 10 + 9;
  const unit = 10 ** p.decimals;
  return Math.round(v * unit + 1e-7) / unit;
}

export const hasPrice = (text) => new RegExp(PRICE.source, "iu").test(text);

/** Değişen metni döndürür; fiyat yoksa null, sonuç sıfır veya altıysa NaN. loose: para birimsiz sayılar da. */
export function changePrice(text, change, loose = false) {
  const target = change.mode === "rate" ? change.to : null;
  let found = false;
  let bad = false;
  const one = (s, currency) => {
    const p = parse(s);
    const v = compute(p, change);
    if (!(v > 0)) bad = true;
    return format(v, p, target ?? currency);
  };
  let out = text.replace(PRICE, (all, c1, s1, n1, n2, s2, c2) => {
    found = true;
    if (!target) return c1 ? c1 + s1 + one(n1, c1) : one(n2, c2) + s2 + c2;
    if (symbolOf(c1 ?? c2) === target) return all;
    const n = one(n1 ?? n2, target);
    // $ ve £ önde, € ve ₺ eski işaretin yerinde, diğerleri sonda yazılır
    if ("$£".includes(target)) return target + n;
    if ("€₺".includes(target)) return c1 ? target + s1 + n : n + s2 + target;
    return `${n} ${target}`;
  });
  if (!found && loose && PLAIN.test(text.trim())) { found = true; out = one(text.trim(), ""); }
  return bad ? NaN : found ? out : null;
}

/** Yazı tek bir fiyattan (veya sayıdan) oluşuyorsa parçaları, değilse null. */
export function onePrice(text) {
  const t = text.trim();
  const m = [...t.matchAll(PRICE)];
  if (m.length === 1 && m[0][0] === t) {
    const [, c1, s1, n1, n2, s2, c2] = m[0];
    return { ...parse(n1 ?? n2), before: c1 ? c1 + s1 : "", after: c2 ? s2 + c2 : "" };
  }
  return PLAIN.test(t) ? { ...parse(t), before: "", after: "" } : null;
}

/** Sayıyı örnek fiyatın biçiminde yazar; kuruş gerekiyorsa eklenir. */
export function priceLike(price, value) {
  const cents = Math.abs(value * 10 ** price.decimals - Math.round(value * 10 ** price.decimals)) > 1e-6;
  return price.before + format(value, cents ? { ...price, decimals: 2 } : price, price.before + price.after) + price.after;
}
