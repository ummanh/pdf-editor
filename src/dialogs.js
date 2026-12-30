// Bilgisayar ve telefon ekranlarının ortak pencereleri: ilerleme, şifre, toplu fiyat, bul-değiştir, Excel, filigran.
// Sayfanın kendi betiğindeki $, t, api, act, guard, ask, apply, toast, pages, selected ve showPlace'i kullanır.

const union = (list) => list.map((m) => m.bbox).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);

/** Seçilenleri birbirine hizalamak için her birinin kayması: [[dx, dy]] */
function alignShifts(items, how) {
  // Yazının yüksekliği yazı tipine göre değişir; aynı boydaki yazılar taban çizgisinden hizalansın
  const boxes = items.map((m) => (m.kind === "text" && m.dir[0] > 0.99
    ? { bbox: [m.bbox[0], m.origin[1] - m.size * 0.72, m.bbox[2], m.origin[1] + m.size * 0.2] } : m));
  const [x0, y0, x1, y1] = union(boxes);
  return boxes.map(({ bbox: [a, b, c, d] }) => ({
    left: [x0 - a, 0], center: [(x0 + x1 - a - c) / 2, 0], right: [x1 - c, 0],
    top: [0, y0 - b], middle: [0, (y0 + y1 - b - d) / 2], bottom: [0, y1 - d],
  })[how]);
}

/** Seçili resmin sırası ve mürekkep görünümü; resmin yeri değişmez, sırası değişebilir. */
const imageDo = (run) => act(async () => {
  if (selected?.items[0]?.kind !== "image") return;
  const { p, items: [image] } = selected;
  apply(await run(pages.indexOf(p), image));
  await reselect(p, [image]);
});
$("imgFront").onclick = imageDo((i, m) => api.orderImage(i, m.id, true));
$("imgBack").onclick = imageDo((i, m) => api.orderImage(i, m.id, false));
$("imgInk").onclick = imageDo((i, m) => api.setInk(i, m.id, !m.ink));
/** Tek resim seçiliyken görünen düğmeler */
function showImageTools(image) {
  for (const id of ["imgFront", "imgBack", "imgInk"]) $(id).hidden = !image;
  if (image) $("imgInk").setAttribute("aria-pressed", !!image.ink);
}

/** Pencerelerdeki dil ve para birimi listeleri */
function fillLists(langs, currencies, lang) {
  $("ocrLangs").replaceChildren(...langs.map((l) => make("label", {}, make("input", { type: "checkbox", value: l.ocr }), ` ${l.name}`)));
  $("priceTo").replaceChildren(...currencies.map((c) => new Option(c, c)));
  $("priceTo").value = { az: "₼", tr: "₺", en: "$", ru: "₽", uk: "₴", kk: "₸", pl: "zł" }[lang] ?? "€";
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

// ---- Şifre koyma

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
  showPlace(hits[hitAt]);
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

// ---- Excel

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
