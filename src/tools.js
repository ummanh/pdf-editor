// Sayfa paneli, bul-değiştir ve pencereler. ui.js'teki işlevleri kullanır.

// ---- Dil ve ayarlar

function applySettings({ settings, strings: next }) {
  strings = next;
  document.documentElement.lang = settings.lang;
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = MAC ? t(el.dataset.t).replace("Ctrl", "⌘") : t(el.dataset.t);
  for (const el of document.querySelectorAll("[data-tip], [data-key]")) {
    const key = (el.dataset.key ?? "").replace(/Ctrl\+/, MAC ? "⌘" : "Ctrl+").replace(/Shift\+/, MAC ? "⇧" : "Shift+");
    const tip = el.dataset.tip ? t(el.dataset.tip) : "";
    el.title = tip && key ? `${tip} (${key})` : tip || key;
    if (tip && !el.dataset.t) el.setAttribute("aria-label", tip);
  }
  for (const el of document.querySelectorAll("[data-hint]")) {
    el.setAttribute("aria-label", t(el.dataset.hint));
    if (el.tagName === "INPUT") el.placeholder = t(el.dataset.hint);
  }
  $("lang").value = settings.lang;
  $("showChanges").checked = $("changesShow").checked = settings.summary;
  for (const c of $("ocrLangs").querySelectorAll("input")) c.checked = settings.ocr.includes(c.value);
  $("theme").value = settings.theme;
  for (const p of pages) p.stamp = null;
  if (pages.length) refresh();
}
$("settings").onclick = () => $("settingsDialog").showModal();
$("licenses").onclick = () => api.licenses();
for (const id of ["lang", "theme"]) $(id).onchange = guard(async () => applySettings(await api.setSettings({ [id]: $(id).value })));

/** Pencereyi açar; kapatan düğmenin değerini döndürür (Esc: ""). */
function ask(id) {
  const d = $(id);
  d.returnValue = "";
  d.showModal();
  return new Promise((done) => d.addEventListener("close", () => done(d.returnValue), { once: true }));
}

// ---- Uzun işler

let busy = false;
/** run bitene kadar ilerleme penceresi gösterir; stop verilirse vazgeçilebilir. */
async function withProgress(text, run, stop = null) {
  $("busyText").textContent = text;
  $("busyBar").value = 0;
  $("busyStop").hidden = !stop;
  $("busyStop").disabled = false;
  $("busyStop").onclick = () => { $("busyStop").disabled = true; stop(); };
  busy = true;
  $("busyDialog").showModal();
  try {
    return await run();
  } finally {
    busy = false;
    $("busyDialog").close();
  }
}
$("busyDialog").addEventListener("cancel", (e) => { e.preventDefault(); if (!$("busyStop").hidden) $("busyStop").click(); });
$("busyDialog").addEventListener("close", () => { if (busy) $("busyDialog").showModal(); });
bridge.onProgress((ratio) => { $("busyBar").value = ratio; });

const print = act(async () => { if (!$("print").disabled) await withProgress(t("print.busy"), () => api.print()); });
$("print").onclick = print;

// ---- Yazı tanıma

$("ocr").onclick = act(async () => {
  if (await ask("ocrDialog") !== "ok") return;
  const all = document.querySelector("[name=ocrScope]:checked").value === "all";
  const list = all ? pages.map((_, i) => i) : [currentPage()];
  const langs = [...$("ocrLangs").querySelectorAll(":checked")].map((c) => c.value);
  const s = await withProgress(t("ocr.busy"), () => api.ocr(list, langs), () => api.stopOcr());
  if (!s) return;
  setMode("edit");
  apply(s);
  toast(s.result ? t("ocr.done", { n: s.result }) : t("ocr.nothing"));
});

// ---- Şifre

async function askPassword({ needPassword, wrong }) {
  $("askName").textContent = needPassword.split(/[\\/]/).pop();
  $("askError").textContent = wrong ? t("ask.wrong") : "";
  $("askPass").value = "";
  const ok = await ask("askDialog") === "ok";
  const value = $("askPass").value;
  $("askPass").value = "";
  return ok ? value : null;
}

$("password").onclick = act(() => {
  $("passNew").value = $("passAgain").value = $("passError").textContent = "";
  $("passRemove").hidden = $("password").getAttribute("aria-pressed") !== "true";
  $("passDialog").showModal();
});
const setPassword = async (value, message) => {
  try {
    setState(await api.setPassword(value));
    $("passDialog").close();
    toast(t(message));
  } catch (e) {
    $("passError").textContent = e.message;
  }
};
$("passDialog").querySelector("form").onsubmit = (e) => {
  e.preventDefault();
  const [a, b] = [$("passNew").value, $("passAgain").value];
  if (!a) return $("passNew").focus();
  if (a !== b) { $("passError").textContent = t("pass.mismatch"); return; }
  setPassword(a, "pass.isSet");
};
$("passRemove").onclick = () => setPassword(null, "pass.removed");
$("passCancel").onclick = () => $("passDialog").close();
$("passDialog").addEventListener("close", () => { $("passNew").value = $("passAgain").value = ""; });

// ---- Toplu fiyat

let priceCols = [];
let priceChosen = [];
let priceTurn = 0;

function priceInput() {
  const amount = Number($("priceAmount").value.trim().replace(",", "."));
  const chosen = $("priceScope").querySelector("[value=chosen]")?.checked;
  const items = chosen ? priceChosen
    : [...$("priceScope").querySelectorAll("[data-col]:checked")].flatMap((c) => priceCols[c.dataset.col].items);
  const rate = $("priceMode").value === "rate";
  $("priceSign").hidden = rate;
  $("priceTo").hidden = $("priceRateHint").hidden = !rate;
  const change = { mode: $("priceMode").value, amount: rate ? amount : amount * $("priceSign").value, round: $("priceRound").value, ...(rate && { to: $("priceTo").value }) };
  return { items, change, valid: amount > 0 };
}

const previewPrices = guard(async () => {
  const turn = ++priceTurn;
  const { items, change, valid } = priceInput();
  const list = valid ? await api.previewPrices(items, change) : [];
  if (turn !== priceTurn) return; // bu sırada seçim değişti
  const bad = list.some((p) => p.to === null);
  const real = list.filter((p) => p.from !== p.to);
  $("priceCount").className = bad ? "bad" : "";
  $("priceCount").textContent = bad ? t("err.priceNegative") : t("price.count", { n: real.length });
  $("priceOk").disabled = bad || !real.length;
  $("priceList").replaceChildren(...real.slice(0, 200).map((p) => {
    const d = document.createElement("div");
    d.textContent = `${p.from.trim()} → ${p.to?.trim() ?? "?"}`;
    return d;
  }));
});

const openPrices = act(async () => {
  const page = selected && pages.indexOf(selected.p);
  priceChosen = (selected?.items ?? []).filter((m) => m.kind === "text" && /\d/.test(m.text)).map((m) => ({ page, id: m.id }));
  priceCols = await api.priceColumns();
  if (!priceCols.length && !priceChosen.length) return toast(t("price.none"), true);
  const option = (text, attrs) => {
    const label = document.createElement("label");
    const input = Object.assign(document.createElement("input"), { type: "checkbox", checked: attrs.checked });
    if (attrs.value) input.value = attrs.value;
    if (attrs.col !== undefined) input.dataset.col = attrs.col;
    label.append(input, ` ${text}`);
    return label;
  };
  $("priceScope").replaceChildren(
    ...(priceChosen.length ? [option(t("price.selected", { n: priceChosen.length }), { value: "chosen", checked: true })] : []),
    ...priceCols.map((c, i) => option(`${c.label || t("price.column", { n: i + 1 })} (${c.items.length})`, { col: i, checked: !priceChosen.length })));
  previewPrices();
  $("priceAmount").select();
  if (await ask("priceDialog") !== "ok") return;
  const { items, change } = priceInput();
  const s = await api.changePrices(items, change);
  apply(s);
  toast(t("price.done", { n: s.result }));
});
$("prices").onclick = $("selPrice").onclick = openPrices;
$("priceScope").onchange = (e) => {
  // Seçili yazılar ile sütunlar aynı anda seçilmez
  const chosen = $("priceScope").querySelector("[value=chosen]");
  if (chosen && e.target.checked) for (const c of $("priceScope").querySelectorAll("input")) if ((c === chosen) !== (e.target === chosen)) c.checked = false;
  previewPrices();
};
for (const id of ["priceSign", "priceTo", "priceAmount", "priceMode", "priceRound"]) $(id).oninput = previewPrices;

// ---- Bul ve değiştir

let hits = [];
let hitAt = 0;
let findTurn = 0;

function showHits() {
  for (const n of document.querySelectorAll(".hit")) n.remove();
  $("findCount").textContent = !$("findQuery").value ? "" : hits.length ? `${hitAt + 1}/${hits.length}` : t("find.none");
  for (const id of ["findPrev", "findNext", "findOne", "findAll"]) $(id).disabled = !hits.length;
  if ($("findbar").hidden) return;
  hits.slice(0, 3000).forEach((h, i) => {
    const p = pages[h.page];
    if (!p) return;
    const n = document.createElement("div");
    const [x0, y0, x1, y1] = h.bbox;
    n.className = i === hitAt ? "hit now" : "hit";
    n.style.cssText = `left:${x0 / p.width * 100}%;top:${y0 / p.height * 100}%;width:${(x1 - x0) / p.width * 100}%;height:${(y1 - y0) / p.height * 100}%`;
    p.el.append(n);
  });
}

function goToHit(at) {
  if (!hits.length) return;
  hitAt = (at + hits.length) % hits.length;
  showHits();
  const { page, bbox } = hits[hitAt];
  const y = pages[page].el.offsetTop - view.offsetTop + bbox[1] * zoom * PT;
  if (y < view.scrollTop + 60 || y > view.scrollTop + view.clientHeight - 120) view.scrollTop = y - view.clientHeight / 2;
}

const search = guard(async () => {
  const turn = ++findTurn;
  const found = $("findQuery").value ? await api.find($("findQuery").value, $("findCase").checked) : [];
  if (turn !== findTurn) return;
  hits = found;
  hitAt = Math.min(hitAt, Math.max(0, hits.length - 1));
  showHits();
});

function openFind() {
  if ($("find").disabled) return;
  $("findbar").hidden = false;
  $("find").setAttribute("aria-pressed", true);
  $("findQuery").focus();
  $("findQuery").select();
  search();
}
function closeFind() {
  $("findbar").hidden = true;
  $("find").setAttribute("aria-pressed", false);
  showHits();
}
const replaceHits = (all) => act(async () => {
  await search(); // açık kutu yeni uygulandıysa yerler değişmiş olabilir
  if (!hits.length) return;
  const s = await api.replaceText($("findQuery").value, $("findWith").value, $("findCase").checked, all ? null : hits[hitAt]);
  apply(s);
  await search();
  if (all) toast(t("find.done", { n: s.result }));
  else goToHit(hitAt);
});
$("find").onclick = act(() => ($("findbar").hidden ? openFind() : closeFind()));
$("findClose").onclick = closeFind;
$("findQuery").oninput = $("findCase").onchange = async () => { hitAt = 0; await search(); goToHit(0); };
$("findPrev").onclick = () => goToHit(hitAt - 1);
$("findNext").onclick = () => goToHit(hitAt + 1);
$("findOne").onclick = replaceHits(false);
$("findAll").onclick = replaceHits(true);
$("findbar").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target.matches("input")) return;
  e.preventDefault();
  if (e.target === $("findWith")) $("findOne").click();
  else goToHit(hitAt + (e.shiftKey ? -1 : 1));
});

// ---- Sayfa paneli

let picked = new Set(); // seçili sayfa sıraları
let pickFrom = 0;
let thumbDrag = null;
let thumbs = [];
const THUMB = 130;

const thumbObserver = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const th = thumbs[e.target.dataset.i];
    if (!th || th.el !== e.target) continue;
    th.visible = e.isIntersecting;
    if (th.visible) drawThumb(th);
  }
}, { root: $("thumbs"), rootMargin: "300px" });

const drawThumb = guard(async (th) => {
  if (th.version === version) return;
  const now = th.version = version;
  const i = +th.el.dataset.i;
  const png = await api.render(i, THUMB / pages[i].width * devicePixelRatio);
  if (th.version !== now) return;
  const old = th.img.src;
  th.img.src = URL.createObjectURL(new Blob([png], { type: "image/png" }));
  if (old) URL.revokeObjectURL(old);
});

function buildThumbs() {
  if ($("side").hidden) return;
  picked = new Set([...picked].filter((i) => i < pages.length));
  if (thumbs.length !== pages.length) {
    thumbObserver.disconnect();
    for (const th of thumbs) if (th.img.src) URL.revokeObjectURL(th.img.src);
    thumbs = pages.map((_, i) => {
      const el = document.createElement("div");
      el.className = "thumb";
      el.dataset.i = i;
      el.innerHTML = `<div><img alt=""></div><span>${i + 1}</span>`;
      el.onmousedown = (e) => { if (e.button === 0) { e.preventDefault(); thumbDrag = { i, y: e.clientY, e, moved: false }; } };
      return { el, img: el.querySelector("img") };
    });
    $("thumbs").replaceChildren(...thumbs.map((th) => th.el));
    for (const th of thumbs) thumbObserver.observe(th.el);
  }
  thumbs.forEach((th, i) => { th.el.firstChild.style.height = `${THUMB * pages[i].height / pages[i].width}px`; if (th.visible) drawThumb(th); });
  markThumbs();
}

function markThumbs() {
  if ($("side").hidden || !pages.length) return;
  const now = currentPage();
  thumbs.forEach((th, i) => {
    th.el.classList.toggle("picked", picked.has(i));
    th.el.classList.toggle("now", i === now);
  });
}
view.addEventListener("scroll", () => requestAnimationFrame(markThumbs));

function pickThumb(i, e) {
  if (e.shiftKey) picked = new Set(Array.from({ length: Math.abs(i - pickFrom) + 1 }, (_, k) => Math.min(i, pickFrom) + k));
  else {
    if (!(e.ctrlKey || e.metaKey)) picked = new Set([i]);
    else if (picked.has(i)) picked.delete(i);
    else picked.add(i);
    pickFrom = i;
  }
  view.scrollTop = pages[i].el.offsetTop - view.offsetTop - 12;
  markThumbs();
}

document.addEventListener("mousemove", (e) => {
  const d = thumbDrag;
  if (!d) return;
  d.moved ||= Math.abs(e.clientY - d.y) > 6;
  if (!d.moved) return;
  const box = $("thumbs");
  const r = box.getBoundingClientRect();
  if (e.clientY < r.top + 30) box.scrollTop -= 12;
  if (e.clientY > r.bottom - 30) box.scrollTop += 12;
  const y = e.clientY - r.top + box.scrollTop;
  d.to = thumbs.filter((th) => th.el.offsetTop + th.el.offsetHeight / 2 < y).length;
  d.mark ??= box.appendChild(Object.assign(document.createElement("div"), { id: "thumbMark" }));
  d.mark.style.top = `${(thumbs[d.to]?.el.offsetTop ?? thumbs.at(-1).el.offsetTop + thumbs.at(-1).el.offsetHeight) - 1}px`;
});
document.addEventListener("mouseup", guard(async (e) => {
  const d = thumbDrag;
  if (!d) return;
  thumbDrag = null;
  d.mark?.remove();
  if (!d.moved) return pickThumb(d.i, e);
  const all = pages.map((_, i) => i);
  const moving = picked.has(d.i) ? all.filter((i) => picked.has(i)) : [d.i];
  const before = all.slice(0, d.to).filter((i) => !moving.includes(i));
  const order = [...before, ...moving, ...all.slice(d.to).filter((i) => !moving.includes(i))];
  if (order.every((v, i) => v === i) || !(await commit())) return;
  const s = await api.arrangePages(order);
  picked = new Set(moving.map((_, k) => before.length + k));
  apply(s);
}));

/** Seçili sayfalar; seçim yoksa ekrandaki sayfa */
const pickedPages = () => (picked.size ? [...picked].sort((a, b) => a - b) : [currentPage()]);

$("pages").onclick = act(() => {
  $("side").hidden = !$("side").hidden;
  $("pages").setAttribute("aria-pressed", !$("side").hidden);
  buildThumbs();
});
$("pgLeft").onclick = act(async () => apply(await api.rotatePages(pickedPages(), -90)));
$("pgRight").onclick = act(async () => apply(await api.rotatePages(pickedPages(), 90)));
$("pgDelete").onclick = act(async () => {
  const list = pickedPages();
  const s = await api.arrangePages(pages.map((_, i) => i).filter((i) => !list.includes(i)));
  picked.clear();
  apply(s);
  toast(t("pg.deleted", { n: list.length }), false, { label: t("undo"), run: () => undo() });
});
$("pgBlank").onclick = act(async () => {
  const at = pickedPages().at(-1) + 1;
  const s = await api.insertBlank(at);
  picked = new Set([at]);
  apply(s);
});
$("pgInsert").onclick = act(async () => {
  let at = pickedPages().at(-1) + 1;
  const first = at;
  for (const file of await api.pickPdfs()) {
    const s = await withPassword((password) => api.insertPdf(at, file, password));
    if (!s) continue;
    apply(s);
    at += s.result;
  }
  if (at === first) return;
  picked = new Set(Array.from({ length: at - first }, (_, k) => first + k));
  markThumbs();
  toast(t("pg.inserted", { n: at - first }));
});
$("pgExtract").onclick = act(async () => {
  const name = await api.extractPages(pickedPages());
  if (name) toast(t("savedAs", { name }));
});

// ---- Belge değişince

function documentChanged() {
  buildThumbs();
  if (!$("findbar").hidden) search();
}

// ---- Açılış

$("recoverDialog").addEventListener("cancel", (e) => e.preventDefault());
guard(async () => {
  const { file, recover, ...rest } = await api.boot();
  fillChoices(rest);
  applySettings(rest);
  if (recover) {
    $("recoverText").textContent = t("recover.text", { name: recover.name, time: new Date(recover.time).toLocaleString(rest.settings.lang) });
    if (await ask("recoverDialog") === "yes") {
      const doc = await withPassword((password) => api.restore(password));
      if (doc) return show(doc);
    } else await api.dropBackup();
  }
  if (file) await open(file);
})();
