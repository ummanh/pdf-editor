// Değişiklik özeti, imza/kaşe, Excel, filigran, küçültme, resim dönüştürme ve son açılanlar.

const make = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};
const imageUrl = (bytes) => URL.createObjectURL(new Blob([bytes], { type: "image/png" }));

/** Açılışta bir kez: diller, para birimleri ve son açılanlar */
function fillChoices({ langs, currencies, recent, settings, version }) {
  if (version) $("appVersion").textContent = `PDF Editor ${version}.`;
  $("lang").replaceChildren(...langs.map((l) => new Option(l.name, l.id)));
  $("ocrLangs").replaceChildren(...langs.map((l) => make("label", {}, make("input", { type: "checkbox", value: l.ocr }), ` ${l.name}`)));
  $("priceTo").replaceChildren(...currencies.map((c) => new Option(c, c)));
  $("priceTo").value = { az: "₼", tr: "₺", en: "$", ru: "₽", uk: "₴", kk: "₸", pl: "zł" }[settings.lang] ?? "€";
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

/**
 * Kâğıt zemini saydam yapar ve kenar boşluklarını keser. Zemin bölge bölge ölçülür:
 * telefonla çekilen fotoğrafta kâğıdın bir yanı daha karanlık olabilir.
 */
function cleanPaper({ data, width: W, height: H }) {
  const N = 12;
  const [cw, ch] = [W / N, H / N];
  const paper = [];
  for (let gy = 0; gy < N; gy++) for (let gx = 0; gx < N; gx++) {
    const list = [];
    for (let y = Math.floor(gy * ch); y < (gy + 1) * ch && y < H; y += 2) for (let x = Math.floor(gx * cw); x < (gx + 1) * cw && x < W; x += 2) {
      const i = (y * W + x) * 4;
      list.push([data[i], data[i + 1], data[i + 2]]);
    }
    list.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
    paper.push(list[Math.floor(list.length * 0.8)] ?? [255, 255, 255]);
  }
  // Mürekkeple dolu bölgenin zemini komşularının en açığıdır
  const light = (c) => c[0] + c[1] + c[2];
  const best = paper.map((_, n) => {
    let top = paper[n];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const [x, y] = [(n % N) + dx, Math.floor(n / N) + dy];
      if (x >= 0 && x < N && y >= 0 && y < N && light(paper[y * N + x]) > light(top)) top = paper[y * N + x];
    }
    return top;
  });
  const box = [W, H, -1, -1];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(N - 1, Math.max(0, x / cw - 0.5));
    const fy = Math.min(N - 1, Math.max(0, y / ch - 0.5));
    const [x0, y0] = [Math.floor(fx), Math.floor(fy)];
    const [x1, y1] = [Math.min(N - 1, x0 + 1), Math.min(N - 1, y0 + 1)];
    const [kx, ky] = [fx - x0, fy - y0];
    const i = (y * W + x) * 4;
    const rate = [0, 1, 2].map((c) => {
      const top = best[y0 * N + x0][c] * (1 - kx) + best[y0 * N + x1][c] * kx;
      const low = best[y1 * N + x0][c] * (1 - kx) + best[y1 * N + x1][c] * kx;
      return Math.min(1, data[i + c] / Math.max(1, top * (1 - ky) + low * ky));
    });
    const a = Math.min(1, Math.max(0, (1 - Math.min(...rate) - 0.14) / 0.3));
    for (let c = 0; c < 3; c++) data[i + c] = a ? Math.max(0, Math.min(255, 255 * (rate[c] - 1 + a) / a)) : 0;
    data[i + 3] = Math.round(a * 255);
    if (a > 0.3) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  }
  return box[2] < 0 ? null : box;
}

async function stampPng(file, clean) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error(t("err.imageType")); });
  const f = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * f)), Math.max(1, Math.round(bmp.height * f)));
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, c.width, c.height);
  let out = c;
  if (clean) {
    const px = g.getImageData(0, 0, c.width, c.height);
    let see = false; // zemini zaten saydam olan resme dokunulmaz
    for (let i = 3; i < px.data.length && !see; i += 4) see = px.data[i] < 200;
    const box = see ? null : cleanPaper(px);
    if (box) {
      const pad = 6;
      const [x0, y0] = [Math.max(0, box[0] - pad), Math.max(0, box[1] - pad)];
      out = new OffscreenCanvas(Math.min(c.width, box[2] + pad + 1) - x0, Math.min(c.height, box[3] + pad + 1) - y0);
      out.getContext("2d").putImageData(px, -x0, -y0);
    }
  }
  return new Uint8Array(await (await out.convertToBlob({ type: "image/png" })).arrayBuffer());
}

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

function countExcel() {
  const n = $("excelList").querySelectorAll(":checked").length;
  $("excelCount").textContent = t("excel.count", { n });
  $("excelOk").disabled = !n;
}
$("excelIn").onclick = act(async () => {
  const r = await api.excelImport();
  if (!r) return;
  const { changes, problems } = r;
  if (!changes.length && !problems.length) return toast(t("excel.same"));
  $("excelList").replaceChildren(make("tbody", {}, ...changes.map((c, i) => {
    const input = make("input", { type: "checkbox", value: i, checked: !c.why });
    const label = [c.label, c.column].filter(Boolean).join(" · ");
    input.setAttribute("aria-label", `${label}: ${c.from} → ${c.to}`);
    return make("tr", {}, make("td", {}, input), make("td", {}, label, ...(c.why ? [make("small", {}, t(`why.${c.why}`))] : [])),
      make("td", { className: "num" }, make("del", {}, c.from), " → ", make("b", {}, c.to)));
  })));
  $("excelProblems").hidden = !problems.length;
  $("excelProblems").open = !changes.length;
  $("excelProblems").firstElementChild.textContent = t("excel.problems", { n: problems.length });
  $("excelProblems").lastElementChild.replaceChildren(...problems.map((p) => make("li", {}, `${[p.label, p.column].filter(Boolean).join(" · ")}: ${t(`why.${p.why}`)}`)));
  $("excelList").onchange = ({ target }) => {
    // Aynı fiyat için iki farklı değer birlikte seçilemez
    const same = changes[target.value];
    if (target.checked) for (const c of $("excelList").querySelectorAll(":checked")) {
      const o = changes[c.value];
      if (c !== target && o.page === same.page && o.id === same.id) c.checked = false;
    }
    countExcel();
  };
  countExcel();
  if (await ask("excelDialog") !== "ok") return;
  const list = [...$("excelList").querySelectorAll(":checked")].map((c) => changes[c.value]);
  const s = await api.setTexts(list);
  apply(s);
  toast(t("price.done", { n: s.result }));
});

// ---- Filigran, logo ve sayfa numarası

let logo = null; // seçilen logo dosyasının baytları
const markKind = () => document.querySelector("[name=markKind]:checked").value;
function showMarkFields() {
  const kind = markKind();
  for (const el of $("marksDialog").querySelectorAll("[data-for]")) el.hidden = !el.dataset.for.split(" ").includes(kind);
  $("markOk").disabled = kind === "text" ? !$("markText").value.trim() : kind === "logo" && !logo;
}
for (const r of document.querySelectorAll("[name=markKind]")) r.onchange = () => {
  $("markPos").value = markKind() === "logo" ? "top-right" : "bottom-center";
  $("markOpacity").value = markKind() === "logo" ? 100 : 20;
  showMarkFields();
};
$("markText").oninput = showMarkFields;
$("markLogo").onclick = () => { $("logoFile").value = ""; $("logoFile").click(); };
$("logoFile").onchange = guard(async () => {
  const file = $("logoFile").files[0];
  if (!file) return;
  logo = await readImage(file);
  URL.revokeObjectURL($("markLogoImg").src);
  $("markLogoImg").src = imageUrl(logo);
  $("markLogoImg").hidden = false;
  showMarkFields();
});
const within = (id, low, high, other) => { const n = Number($(id).value); return $(id).value && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : other; };

$("marks").onclick = act(async () => {
  $("markRemove").hidden = !(await api.marks()).length;
  $("markText").value ||= t("marks.draft");
  showMarkFields();
  const answer = await ask("marksDialog");
  if (answer === "remove") {
    apply(await api.removeMarks());
    return toast(t("marks.removed"));
  }
  if (answer !== "ok") return;
  const kind = markKind();
  const [opacity, pos] = [$("markOpacity").value / 100, $("markPos").value];
  apply(await api.addMark({
    text: () => ({ kind, text: $("markText").value.trim(), color: fromHex($("markColor").value), opacity, flat: $("markFlat").checked }),
    logo: () => ({ kind, bytes: logo, pos, size: within("markWidth", 3, 100, 15), opacity }),
    number: () => ({ kind, pos, size: within("markSize", 6, 40, 10), start: Math.round(within("markStart", 0, 99999, 1)), total: $("markTotal").checked, skipFirst: $("markSkip").checked }),
  }[kind]()));
  toast(t("marks.done", { n: pages.length }));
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
  show(await api.openImages(list, path ? path.replace(/[\\/][^\\/]*$/, "") : null));
})();
$("fromImages").onclick = $("fromImages2").onclick = () => { $("pagesFile").value = ""; $("pagesFile").click(); };
$("pagesFile").onchange = () => pdfFromImages([...$("pagesFile").files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })));
