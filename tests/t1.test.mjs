// T1 checks. Run: npm test   (live check: set SITE_URL=https://... first)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const html = read("web/index.html");
const css = read("web/css/theme.css");
const fontUrls = [...css.matchAll(/url\((\/fonts\/[^)]+)\)/g)].map((m) => m[1]);

test("masthead and tagline are on the page", () => {
  assert.match(html, /<h1>The GoodTimes<\/h1>/);
  assert.match(html, /Trusted news, tailored to your interests\./);
});

test("no external font or script calls (fonts are self-hosted)", () => {
  assert.doesNotMatch(html + css, /fonts\.googleapis|fonts\.gstatic|https?:\/\//);
});

test("theme uses the DESIGN.md palette", () => {
  assert.match(css, /\.ctl>div\{min-width:0\}/, "controls must not widen the page on phones");
  for (const c of ["#1f1c19", "#24201c", "#3a332c", "#efe6d6", "#b9ad99", "#e07a6c", "#f6f1e4", "#ecdcc0", "#8a2b1f"]) {
    assert.ok(css.includes(c), `missing colour ${c}`);
  }
});

test("all four DESIGN.md font families are declared with the right weights", () => {
  for (const [fam, weight] of [["UnifrakturMaguntia", 400], ["Playfair Display", 700], ["PT Serif", 400], ["PT Serif", 700], ["Oswald", 500]]) {
    const re = new RegExp(`font-family:"${fam}";[^}]*font-weight:${weight}`);
    assert.match(css, re, `${fam} ${weight}`);
  }
});

test("every font file exists and is real WOFF2", () => {
  assert.equal(fontUrls.length, 6);
  for (const u of fontUrls) {
    const p = new URL("web" + u, root);
    assert.ok(existsSync(p), u);
    assert.equal(readFileSync(p).subarray(0, 4).toString("latin1"), "wOF2", u);
  }
});

test("D1 schema creates all five tables", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(read("db/schema.sql"));
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name);
  assert.deepEqual(names, ["editions", "source_health", "sources", "stories", "story_sources"]);
});

test("live site serves the page, theme and fonts", { skip: !process.env.SITE_URL && "SITE_URL not set" }, async () => {
  const base = process.env.SITE_URL.replace(/\/$/, "");
  const page = await fetch(base + "/");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<h1>The GoodTimes<\/h1>/);
  const theme = await fetch(base + "/css/theme.css");
  assert.equal(theme.status, 200);
  for (const u of fontUrls) {
    const r = await fetch(base + u);
    assert.equal(r.status, 200, u);
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 4).toString("latin1"), "wOF2", u);
  }
});
