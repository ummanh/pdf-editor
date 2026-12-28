// PDF form alanları: listeleme ve doldurma.
const KINDS = { text: "text", checkbox: "check", radiobutton: "check", combobox: "choice", listbox: "choice" };

const widgets = (page) => page.getWidgets().filter((w) => w.getFieldType() in KINDS);

export function findFields(page) {
  return widgets(page).map((w, id) => {
    const type = KINDS[w.getFieldType()];
    const value = w.getValue();
    return {
      id, type, radio: w.getFieldType() === "radiobutton", bbox: [...w.getBounds()], locked: w.isReadOnly(), label: w.getLabel() || w.getName(),
      value: type === "check" ? isOn(w) : value,
      ...(type === "text" && { multiline: w.isMultiline(), max: w.getMaxLen() || null, secret: w.isPassword() }),
      ...(type === "choice" && { options: w.getOptions() }),
    };
  });
}

const isOn = (w) => {
  const s = w.getObject().get("AS");
  return s.isName() ? s.asName() !== "Off" : !["", "Off"].includes(w.getValue());
};

/** draw(widget, value): mupdf'in yazamadığı harfler için görünümü biz çizeriz. */
export function setField(page, id, value, draw) {
  const w = widgets(page)[id];
  if (!w || w.isReadOnly()) return false;
  const type = KINDS[w.getFieldType()];
  if (type === "check") {
    if (isOn(w) !== value) w.toggle();
  } else if (type === "choice") w.setChoiceValue(value);
  else w.setTextValue(value);
  page.update();
  if (type !== "check" && /[^\x20-\x7e\r\n]/.test(value) && !(type === "text" && (w.isPassword() || w.isComb()))) draw(w, value);
  return true;
}

/** Alanın yazı boyu ve rengi: "/Helv 12 Tf 0 g" */
export function fieldStyle(w) {
  const da = w.getObject().getInheritable("DA");
  const s = da.isString() ? da.asString() : "";
  const n = (re) => re.exec(s)?.[1].trim().split(/\s+/).map(Number);
  const size = n(/([\d.]+)\s+Tf/)?.[0] ?? 0;
  const gray = n(/([\d.]+)\s+g\b/);
  const color = n(/([\d.]+\s+[\d.]+\s+[\d.]+)\s+rg\b/) ?? (gray ? [gray[0], gray[0], gray[0]] : [0, 0, 0]);
  const q = w.getObject().getInheritable("Q");
  return { size, color, align: ["left", "center", "right"][q.isNumber() ? q.asNumber() : 0] ?? "left" };
}
