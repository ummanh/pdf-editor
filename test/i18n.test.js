import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { LANGS, dictionary } from "../src/i18n.js";

const read = (id) => JSON.parse(fs.readFileSync(`src/lang/${id}.json`, "utf8"));
const vars = (s) => [...s.matchAll(/\{\w+\}/g)].map(String).sort().join();

test("her dilde bütün metinler var, {değişkenler} aynı", () => {
  const base = read("tr");
  assert.equal(LANGS.length, 12);
  assert.deepEqual(fs.readdirSync("src/lang").sort(), LANGS.map((l) => `${l.id}.json`).sort());
  for (const { id, ocr } of LANGS) {
    const d = read(id);
    assert.deepEqual(Object.keys(d).sort(), Object.keys(base).sort(), id);
    for (const [k, v] of Object.entries(d)) {
      assert.ok(v.trim(), `${id} ${k}`);
      assert.equal(vars(v), vars(base[k]), `${id} ${k}`);
    }
    assert.ok(fs.existsSync(`assets/ocr/${ocr}.traineddata.gz`), ocr);
  }
});

test("kullanılan her anahtar tanımlı", () => {
  const d = dictionary("tr");
  const used = new Set();
  for (const f of fs.readdirSync("src").filter((x) => /\.(js|html)$/.test(x))) {
    const s = fs.readFileSync(`src/${f}`, "utf8");
    for (const re of [/data-(?:t|tip|hint)="([^"]+)"/g, /\bt\("([^"]+)"/g, /UserError\("([^"]+)"/g, /"((?:row|pass|err)\.\w+)"/g])
      for (const m of s.matchAll(re)) used.add(m[1]);
  }
  assert.ok(used.size > 180, `${used.size}`);
  assert.deepEqual([...used].filter((k) => !d[k]), []);
});
