// Yeni sürüm denetimi: GitHub'dan yalnızca son sürümün numarası sorulur, hiçbir bilgi gönderilmez.

export const PAGE = "https://github.com/ummanh/pdf-editor/releases/latest";
const API = "https://api.github.com/repos/ummanh/pdf-editor/releases/latest";

/** a, b'den yeni mi ("2.10.0" > "2.9.1") */
export function newer(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** Daha yeni sürüm varsa numarası; yoksa veya internete ulaşılamazsa null */
export async function latest(fetch, current) {
  try {
    const r = await fetch(API, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    const [, found] = /^v?(\d+\.\d+\.\d+)$/.exec((await r.json()).tag_name) ?? [];
    return found && newer(found, current) ? found : null;
  } catch {
    return null;
  }
}
