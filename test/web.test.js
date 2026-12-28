import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { LANGS, dictionary } from "../src/i18n.js";

const texts = JSON.parse(fs.readFileSync("web/texts.json", "utf8"));

test("telefon sürümünün metinleri her dilde var", () => {
  assert.deepEqual(Object.keys(texts).sort(), LANGS.map((l) => l.id).sort());
  for (const [id, d] of Object.entries(texts)) {
    assert.deepEqual(Object.keys(d), Object.keys(texts.tr), id);
    for (const [k, v] of Object.entries(d)) assert.ok(v.trim(), `${id} ${k}`);
  }
  const known = { ...dictionary("tr"), ...texts.tr };
  const code = ["web/index.html", "web/app.js", "web/tools.js", "src/pictures.js", "src/dialogs.js"].map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const used = [...code.matchAll(/data-(?:t|tip|hint)="([^"]+)"|\bt\("([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  assert.ok(used.length > 60);
  assert.deepEqual(used.filter((k) => !known[k]), []);
  assert.deepEqual(Object.keys(texts.tr).filter((k) => k.startsWith("m.") && !code.includes(`"${k}"`)), []);
});

test("telefon sürümü hazırlanır; motorda yalnızca bilgisayarda çalışan parça kalmaz", () => {
  execFileSync(process.execPath, ["web/build.js"]);
  const files = JSON.parse(/FILES = (\[.*\]);/.exec(fs.readFileSync("dist/web/sw.js", "utf8"))[1]);
  for (const f of files) assert.ok(fs.existsSync(`dist/web/${f}`), f);
  for (const f of fs.readdirSync("dist/web/src")) assert.doesNotMatch(fs.readFileSync(`dist/web/src/${f}`, "utf8"), /"node:|from "mupdf"/, f);
});
