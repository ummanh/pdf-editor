// Çizgi, kutu ve vurgular PDF açıklaması (annotation) olarak tutulur; başka programlar da tanır.
const TYPES = { Square: "rect", Circle: "ellipse", Line: "line", Highlight: "highlight" };

/** mupdf listeyi saklar; karartma veya silmeden sonra eskimiş olabilir. */
export function annotations(page) {
  page._annots = null;
  return page.getAnnotations();
}

const list = (page) => annotations(page).filter((a) => a.getType() in TYPES);
const quad = ([x0, y0, x1, y1]) => [x0, y0, x1, y0, x0, y1, x1, y1];

export function findShapes(page) {
  return list(page).map((a, id) => {
    const type = TYPES[a.getType()];
    return { id, type, bbox: [...a.getBounds()], ...(type === "line" && { line: a.getLine() }) };
  });
}

/** type: "rect" | "line" | "highlight"; from/to sürüklemenin iki ucu */
export function addShape(page, type, from, to, { color, width }) {
  const box = [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[0], to[0]), Math.max(from[1], to[1])];
  const a = page.createAnnotation({ rect: "Square", line: "Line", highlight: "Highlight" }[type]);
  if (type === "rect") a.setRect(box);
  if (type === "line") a.setLine(from, to);
  if (type === "highlight") a.setQuadPoints([quad(box)]);
  else a.setBorderWidth(width);
  a.setColor(color);
  a.setFlags(4); // yazdırılır
  a.update();
}

export function moveShape(page, id, dx, dy) {
  const a = list(page)[id];
  const type = a.getType();
  if (type === "Line") a.setLine(...a.getLine().map(([x, y]) => [x + dx, y + dy]));
  else if (type === "Highlight") a.setQuadPoints(a.getQuadPoints().map((q) => q.map((v, i) => v + (i % 2 ? dy : dx))));
  else {
    const [x0, y0, x1, y1] = a.getRect();
    a.setRect([x0 + dx, y0 + dy, x1 + dx, y1 + dy]);
  }
  a.update();
}

export function deleteShapes(page, ids) {
  const all = list(page);
  for (const id of ids) page.deleteAnnotation(all[id]);
}
