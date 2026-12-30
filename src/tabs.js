// Sekmeler: her sekmede bir belge açıktır. Belgenin kendisi ana programdadır; burada sekmenin adı ve kaldığı yer tutulur.
// ui.js'teki işlevleri kullanır.

let tabDrag = null;

/** İşi biten düzenlemeyi bekler; açık kutudaki değişiklik uygulanamıyorsa false. */
async function settle() {
  do {
    if (!(await commit())) return false;
    await Promise.allSettled([...running]);
  } while (running.size || active || nudge);
  return true;
}

/** Sekme açma, kapatma ve geçişler sırayla yapılır. */
let turn = Promise.resolve();
const inTurn = (fn) => (...args) => {
  const next = turn.then(async () => { if (await settle()) return await fn(...args); });
  turn = next.catch((e) => toast(e.message, true));
  return turn;
};

/** Ekrandaki sekmenin yerini saklar. */
function leave() {
  current.place = { top: view.scrollTop, mode, picked: [...picked] };
  current.zoom = zoom;
}

/** Sekmeyi ekrana getirir. doc: {name, pages, …}; null: başlangıç sayfası */
function enter(tab, doc) {
  current = tab;
  endWork();
  if (!doc) { showStart(); return; }
  setState(doc);
  drawTabs();
  $("empty").hidden = true;
  zoom = tab.zoom ?? zoom;
  picked = new Set(tab.place?.picked);
  resetThumbs();
  $("side").hidden = !sideOpen;
  setPages(doc.pages, true);
  setMode(tab.place ? tab.place.mode : "edit");
  refresh();
  view.scrollTop = tab.place?.top ?? 0;
  markThumbs();
}

/** Önceki belgeden kalan açık kutu, seçim ve mesajı kaldırır. */
function endWork() {
  closeField();
  deselect();
  $("toast").hidden = true;
}

function showStart() {
  setMode(null);
  setPages([], true);
  resetThumbs();
  $("side").hidden = $("findbar").hidden = true;
  $("find").setAttribute("aria-pressed", "false");
  for (const b of document.querySelectorAll(".doc, #save, #saveAs, #print, #undo, #redo")) b.disabled = true;
  $("empty").hidden = false;
  document.title = "PDF Editor";
  drawTabs();
  api.recent().then(showRecent, () => {});
}

async function switchTo(tab) {
  if (tab === current || !tabs.includes(tab)) return;
  const doc = tab.id === null ? null : await bridgeCall(tab.id, "show");
  leave();
  enter(tab, doc);
  if (doc) offerOcr();
}
const goTab = inTurn(switchTo);

/** Açılan belgeye sekme verir: zaten açıksa ona geçer, başlangıç sayfası boşsa onu kullanır. */
function addTab(doc) {
  const open = tabs.find((x) => x.id === doc.tab);
  if (open === current) return;
  leave();
  if (open) return enter(open, doc);
  let tab = current;
  if (tab.id === null) tab.place = null;
  else tabs.push(tab = { id: null });
  tab.id = doc.tab;
  enter(tab, doc);
  offerOcr();
}

/** Yazısı olmayan sayfada yazı tanımayı bir kez önerir. */
async function offerOcr() {
  const tab = current;
  if (tab.offered) return;
  tab.offered = true;
  const { texts, images } = await api.items(0).catch(() => ({ texts: [1] }));
  if (tab !== current || texts.length) return;
  if (images.length) toast(t("ocr.offer"), false, { label: t("ocr"), run: () => $("ocr").click() });
  else toast(t("none.text"), true);
}

/** Dosyaları sekmelerde açar; açılamayan dosya diğerlerini durdurmaz. */
const openFiles = inTurn(async (files) => {
  let problem = null;
  for (const file of files) {
    try {
      const doc = await withPassword((password) => api.open(file, password));
      if (doc) addTab(doc);
    } catch (e) {
      problem = files.length > 1 ? `${file.split(/[\\/]/).pop()}: ${e.message}` : e.message;
    }
  }
  if (problem) toast(problem, true);
});

/** Program beklenmedik biçimde kapandıysa yedeklenen belgeleri geri getirir. */
const restoreTabs = inTurn(async (list) => {
  for (const { id } of list) {
    try {
      const doc = await withPassword((password) => api.restore(id, password));
      if (doc) addTab(doc);
    } catch (e) { toast(e.message, true); }
  }
});

const newTab = inTurn(async () => {
  let tab = tabs.find((x) => x.id === null);
  if (!tab) tabs.push(tab = { id: null });
  await switchTo(tab);
  $("open2").focus();
});

const closeTab = inTurn(async (tab = current) => {
  if (!tabs.includes(tab) || (tabs.length === 1 && tab.id === null)) return;
  if (tab.dirty) await switchTo(tab); // sorulan belge ekranda görünsün
  if (tab.id !== null && !(await bridgeCall(tab.id, "closeTab"))) return;
  const i = tabs.indexOf(tab);
  tabs.splice(i, 1);
  if (tab !== current) return drawTabs();
  if (!tabs.length) tabs.push({ id: null });
  const next = tabs[Math.min(i, tabs.length - 1)];
  enter(next, next.id === null ? null : await bridgeCall(next.id, "show"));
  if (next.id !== null) offerOcr();
});

const stepTab = (by) => goTab(tabs[(tabs.indexOf(current) + by + tabs.length) % tabs.length]);

function drawTabs() {
  $("tabs").hidden = tabs.length === 1 && tabs[0].id === null;
  $("tabList").replaceChildren(...tabs.map((tab) => {
    const name = tab.id === null ? t("tab.new") : tab.name;
    const label = make("button", { type: "button", className: "name", title: tab.path ?? name }, make("span", {}, name));
    label.setAttribute("role", "tab");
    label.setAttribute("aria-selected", tab === current);
    label.onclick = () => goTab(tab); // klavyeyle; fareyle basınca geçilmiştir
    const close = make("button", { type: "button", className: "close", title: `${t("close")} (${MAC ? "⌘W" : "Ctrl+W"})`, onclick: () => closeTab(tab) }, "✕");
    close.setAttribute("aria-label", `${t("close")}: ${name}`);
    const el = make("div", { className: `tab${tab === current ? " now" : ""}${tab.dirty ? " dirty" : ""}` }, label, close);
    el.onmousedown = (e) => {
      if (e.button === 1) e.preventDefault(); // tekerlekle kaydırma başlamasın
      if (e.button !== 0 || e.target === close) return;
      tabDrag = { tab, x: e.clientX, moved: false };
      goTab(tab);
    };
    el.onauxclick = (e) => { if (e.button === 1) closeTab(tab); };
    return el;
  }));
  $("tabList").querySelector(".now")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
$("tabAdd").onclick = () => newTab();
$("tabList").addEventListener("wheel", (e) => { if (!e.ctrlKey) $("tabList").scrollLeft += e.deltaY || e.deltaX; }, { passive: true });

// Sekmenin yeri sürüklenerek değişir
document.addEventListener("mousemove", (e) => {
  const d = tabDrag;
  if (!d) return;
  if (!e.buttons) { tabDrag = null; return; }
  d.moved ||= Math.abs(e.clientX - d.x) > 6;
  if (!d.moved) return;
  const at = [...$("tabList").children].findIndex((el) => { const r = el.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right; });
  const from = tabs.indexOf(d.tab);
  if (at < 0 || from < 0 || at === from) return;
  tabs.splice(at, 0, ...tabs.splice(from, 1));
  drawTabs();
});
document.addEventListener("mouseup", () => { tabDrag = null; });

bridge.onOpenFiles((files) => openFiles(files));
bridge.onShowTab((id) => goTab(tabs.find((x) => x.id === id)));

// ---- Yeni sürüm

async function checkUpdate() {
  const v = await api.checkUpdate();
  $("update").hidden = !v;
  if (v) $("updateText").textContent = t("update.text", { v });
}
$("updateGet").onclick = guard(() => api.openDownload());
$("updateClose").onclick = () => { $("update").hidden = true; };
$("showUpdates").onchange = guard(async () => {
  await api.setSettings({ updates: $("showUpdates").checked });
  await checkUpdate();
});
