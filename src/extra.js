// Değişiklik özeti, imza/kaşe, Excel, filigran, küçültme, resim dönüştürme ve son açılanlar.

/** Açılışta bir kez: diller, para birimleri ve son açılanlar */
function fillChoices({ langs, currencies, recent, settings, version }) {
  if (version) $("appVersion").textContent = `PDF Editor ${version}.`;
  $("lang").replaceChildren(...langs.map((l) => new Option(l.name, l.id)));
  fillLists(langs, currencies, settings.lang);
  showRecent(recent);
}
function showRecent(recent) {
  $("recent").hidden = !recent.length;
  $("recentList").replaceChildren(...recent.map((r) => make("li", {},
    make("button", { type: "button", title: r.file, onclick: () => open(r.file) }, r.name, make("small", {}, r.folder)))));
}
$("recentClear").onclick = guard(async () => { await api.clearRecent(); $("recent").hidden = true; });

// ---- Menü

$("moreMenu").addEventListener("toggle", (e) => {
  if (e.newState !== "open") return;
  const r = $("more").getBoundingClientRect();
  const w = $("moreMenu").offsetWidth;
  $("moreMenu").style.top = `${r.bottom + 4}px`;
  $("moreMenu").style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
});
$("moreMenu").addEventListener("click", () => $("moreMenu").hidePopover());

// ---- Değişiklik özeti

/** Listeyi doldurur; yazı değişikliği varsa true */
function fillChanges({ texts, added, removed }) {
  $("changesCount").textContent = [
    texts.length ? t("changes.count", { n: texts.length }) : !added && !removed && t("changes.none"),
    added && t("changes.added", { n: added }), removed && t("changes.removed", { n: removed }),
  ].filter(Boolean).join(" · ");
  $("changesList").replaceChildren(make("tbody", {}, ...texts.slice(0, 500).map((c) => make("tr", {},
    make("td", { className: "num" }, t("page", { n: c.page + 1 })),
    make("td", {}, make("del", {}, c.from ?? t("changes.new")), " → ", make("b", {}, c.to ?? t("changes.gone"))))),
    ...(texts.length > 500 ? [make("tr", {}, make("td", {}, "…"))] : [])));
}

/** Kaydetmeden önce değişen yazıları gösterir; kullanıcı vazgeçerse false. */
async function reviewChanges() {
  if (!$("showChanges").checked) return true;
  const c = await api.changes();
  if (!c.texts.length) return true;
  fillChanges(c);
  $("changesTitle").textContent = t("changes.title");
  $("changesOk").textContent = t("save");
  $("changesCancel").hidden = $("changesShowBox").hidden = false;
  return await ask("changesDialog") === "ok";
}
$("changes").onclick = act(async () => {
  fillChanges(await api.changes());
  $("changesTitle").textContent = t("changes");
  $("changesOk").textContent = t("close");
  $("changesCancel").hidden = $("changesShowBox").hidden = true;
  await ask("changesDialog");
});
for (const id of ["showChanges", "changesShow"]) $(id).onchange = guard(async () => {
  const on = $(id).checked;
  $("showChanges").checked = $("changesShow").checked = on;
  await api.setSettings({ summary: on });
});

// ---- İmza ve kaşe

function showStamps(list) {
  for (const img of $("stampList").querySelectorAll("img")) URL.revokeObjectURL(img.src);
  $("stampEmpty").hidden = !!list.length;
  $("stampList").replaceChildren(...list.map(({ id, png }) => {
    const use = make("button", { type: "submit", value: id, className: "use", title: t("stamp.use") }, make("img", { src: imageUrl(png), alt: t("stamp.use") }));
    const gone = make("button", { type: "button", className: "gone", title: t("delete"), onclick: guard(async () => showStamps(await api.deleteStamp(id))) }, "✕");
    gone.setAttribute("aria-label", t("delete"));
    return make("div", {}, use, gone);
  }));
}
$("stamp").onclick = act(async () => {
  showStamps(await api.stamps());
  const id = await ask("stampDialog");
  if (!id) return;
  const p = pages[currentPage()];
  await showAdded(p, await api.placeStamp(pages.indexOf(p), id, visibleCenter(p), [160, 90]));
});
$("stampAdd").onclick = () => { $("stampFile").value = ""; $("stampFile").click(); };
$("stampFile").onchange = guard(async () => {
  const file = $("stampFile").files[0];
  if (file) showStamps(await api.addStamp(await stampPng(file, $("stampClean").checked)));
});

// ---- Excel

$("excelOut").onclick = act(async () => {
  const r = await api.excelExport();
  if (r) toast(t("excel.saved", { n: r.count, name: r.name }));
});

// ---- Küçültme ve resim dönüştürme

$("shrink").onclick = act(async () => {
  if (await ask("shrinkDialog") !== "ok") return;
  const r = await withProgress(t("shrink.busy"), () => api.shrink(document.querySelector("[name=shrinkLevel]:checked").value));
  if (r) toast(r.useless ? t("shrink.useless") : t("shrink.done", r));
});

$("toImage").onclick = act(async () => {
  const chosen = $("side").hidden ? [currentPage()] : pickedPages();
  $("imagePage").textContent = chosen.length > 1 ? t("pages.picked", { n: chosen.length }) : t("ocr.page");
  if (await ask("imageDialog") !== "ok") return;
  const list = document.querySelector("[name=imageScope]:checked").value === "all" ? pages.map((_, i) => i) : chosen;
  const n = await withProgress(t("toImage.busy"), () => api.exportImages(list, $("imageFormat").value, +$("imageDpi").value));
  if (n) toast(t("toImage.done", { n }));
});

const pdfFromImages = (files) => act(async () => {
  const list = [];
  for (const f of files.filter((x) => x.type.startsWith("image/"))) list.push(await readImage(f));
  if (!list.length) return;
  const path = bridge.pathOf(files[0]);
  addTab(await api.openImages(list, path ? path.replace(/[\\/][^\\/]*$/, "") : null));
})();
$("fromImages").onclick = $("fromImages2").onclick = () => { $("pagesFile").value = ""; $("pagesFile").click(); };
$("pagesFile").onchange = () => pdfFromImages([...$("pagesFile").files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })));
