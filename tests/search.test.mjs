// T2/T3 checks: place index output + the real search code. Run `npm run build:places` first, then `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { soundKey } from "../web/js/placekey.js";
import { createPlaceSearch } from "../web/js/search.js";
import { runSearchCases } from "../web/test/run-cases.js";

const dir = new URL("../web/places/", import.meta.url);
const built = existsSync(new URL("meta.json", dir));
const skip = !built && "place index not built (npm run build:places)";
const loadFile = async (f) => (existsSync(new URL(f, dir)) ? JSON.parse(readFileSync(new URL(f, dir), "utf8")) : []);
const places = createPlaceSearch(loadFile);
const data = JSON.parse(readFileSync(new URL("../web/test/search-cases.json", import.meta.url), "utf8"));

test("sound key matches common misspellings", () => {
  assert.equal(soundKey("Navasari"), soundKey("Navsari"));
  assert.equal(soundKey("Bengluru"), soundKey("Bengaluru"));
  assert.equal(soundKey("Calcutta"), soundKey("Kolkata"));
  assert.notEqual(soundKey("Pune"), soundKey("Patna"));
});

test("place index is under 5 MB in total", { skip }, () => {
  const total = readdirSync(dir).reduce((s, f) => s + statSync(new URL(f, dir)).size, 0);
  assert.ok(total < 5 * 1024 * 1024, `total ${(total / 1048576).toFixed(2)} MB`);
});

test("all 38 edition cities are found as their own edition", { skip }, async () => {
  const { editions } = await loadFile("meta.json");
  assert.equal(editions.length, 38);
  for (const e of editions) assert.ok((await places.search(e.name)).some((r) => r.id === e.id && r.edition.id === e.id), e.name);
});

test("SPEC §9.1: all 50 searches + extras pass", { skip }, async () => {
  const results = await runSearchCases(places.search, data);
  assert.equal(results.filter((r) => r.spec).length, 50);
  const failed = results.filter((r) => !r.ok);
  assert.deepEqual(failed, [], failed.map((r) => `${r.q}: want ${r.want}, got ${r.got}`).join("\n"));
});

test("one letter shows edition cities, with no helper message", { skip }, async () => {
  const r = await places.search("m");
  assert.ok(r.length > 0 && r.every((p) => p.edition.id === p.id && /^m/i.test(p.name)), JSON.stringify(r.map((p) => p.name)));
});

test("no outside place-search service is called; unknown text finds nothing", { skip }, async () => {
  const src = readFileSync(new URL("../web/js/search.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /https?:\/\//);
  assert.deepEqual(await places.search("zzqx"), []);
});

test("places beyond 20 km get the nearest edition with a distance (Indore)", { skip }, async () => {
  const indore = (await places.search("Indore")).find((p) => p.name === "Indore");
  assert.ok(indore.distanceKm > 20, JSON.stringify(indore));
  assert.equal(indore.edition.name, "Bhopal");
});
