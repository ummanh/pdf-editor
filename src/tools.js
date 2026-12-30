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
  $("showUpdates").checked = settings.updates;
  $("showChanges").checked = $("changesShow").checked = settings.summary;
  for (const c of $("ocrLangs").querySelectorAll("input")) c.checked = settings.ocr.includes(c.value);
  $("theme").value = settings.theme;
  for (const p of pages) p.stamp = null;
  if (pages.length) refresh();
  drawTabs();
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

/** Bulunan yeri ekrana getirir. */
function showPlace({ page, bbox }) {
  const y = pages[page].el.offsetTop - view.offsetTop + bbox[1] * zoom * PT;
  if (y < view.scrollTop + 60 || y > view.scrollTop + view.clientHeight - 120) view.scrollTop = y - view.clientHeight / 2;
}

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

const drawThumb = drawing(async (th) => {
  if (th.version === version) return;
  const now = th.version = version;
  const i = +th.el.dataset.i;
  const png = await api.render(i, THUMB / pages[i].width * devicePixelRatio);
  if (th.version !== now || thumbs[i] !== th) return;
  const old = th.img.src;
  th.img.src = URL.createObjectURL(new Blob([png], { type: "image/png" }));
  if (old) URL.revokeObjectURL(old);
});

let sideOpen = false; // panel açık mı; başlangıç sayfasında yine de görünmez
function resetThumbs() {
  thumbObserver.disconnect();
  for (const th of thumbs) if (th.img.src) URL.revokeObjectURL(th.img.src);
  thumbs = [];
  $("thumbs").replaceChildren();
}

function buildThumbs() {
  if ($("side").hidden) return;
  picked = new Set([...picked].filter((i) => i < pages.length));
  if (thumbs.length !== pages.length) {
    resetThumbs();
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
  sideOpen = !sideOpen;
  $("side").hidden = !sideOpen;
  $("pages").setAttribute("aria-pressed", sideOpen);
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
  const { files, recover, ...rest } = await api.boot();
  fillChoices(rest);
  applySettings(rest);
  drawTabs();
  if (recover.length) {
    $("recoverText").textContent = t("recover.text", { name: recover.map((r) => r.name).join(", "), time: new Date(recover.at(-1).time).toLocaleString(rest.settings.lang) });
    if (await ask("recoverDialog") === "yes") restoreTabs(recover);
    else await api.dropBackups();
  }
  if (files.length) openFiles(files);
  checkUpdate();
})();
