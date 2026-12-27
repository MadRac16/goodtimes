// T6 checks: health auto-disable, weekly retry, Retry-After, and the /status page (SQLite stands in for D1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { processRun } from "../collector/process.mjs";
import { parseFeed } from "../collector/feeds.mjs";
import { decideHealth, healthSql, retryAfter } from "../collector/health.mjs";
import { loadCities } from "../collector/cities.mjs";
import { loadStatus, renderStatus } from "../functions/status.js";

const cities = loadCities();
function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  db.exec("INSERT INTO sources (id, key, country, level, coverage, publisher, feed_url, role, status, ai_rewrite) VALUES (1,'x','IN','city','Pune','Broken Feed','https://broken.example/rss','primary','active','no'), (2,'y','IN','city','Pune','Refusing Feed','https://refuse.example/rss','primary','active','no')");
  return db;
}
// Same steps as collector/run.mjs: history (newest first) → process → decide → write.
function runOnce(db, fetchedFor, hour) {
  const now = new Date(Date.UTC(2026, 11, 27, hour));
  const history = new Map();
  for (const r of db.prepare("SELECT * FROM source_health ORDER BY run_at DESC").all()) {
    if (!history.has(r.source_id)) history.set(r.source_id, []);
    history.get(r.source_id).push(r);
  }
  const sources = db.prepare("SELECT * FROM sources WHERE health_disabled_at IS NULL").all();
  const run = processRun(sources.map((s) => ({ source: s, fetchedAt: now, ...fetchedFor(s, hour) })), { stories: [], urls: new Set() }, cities, now);
  db.exec(run.sql + "\n" + healthSql(decideHealth(run.health, history), now));
}
const disabled = (db, id) => db.prepare("SELECT health_disabled_at FROM sources WHERE id = ?").get(id).health_disabled_at;
const GOOD = (h) => `<rss><channel><item><title>Pune water cut on Friday ${h}</title><link>https://ok.example/${h}</link><pubDate>Sun, 27 Dec 2026 0${h % 10}:00:00 GMT</pubDate><description>Water supply will be cut in parts of the city on Friday for pipeline repair work, officials said.</description></item></channel></rss>`;
const broken = (s, h) => (s.id === 1 ? { http: 200, xml: "<html>not a feed</html>" } : { http: 200, xml: GOOD(h) });

test("an empty but valid feed is read as 0 items, not an error", () => {
  assert.deepEqual(parseFeed("<rss><channel></channel></rss>"), []);
});

test("done-check: a forced-fail source is switched off after exactly 6 runs", () => {
  const db = freshDb();
  for (let h = 0; h < 5; h++) runOnce(db, broken, h);
  assert.equal(disabled(db, 1), null, "still on after 5 runs");
  runOnce(db, broken, 5);
  assert.ok(disabled(db, 1), "switched off after run 6");
});

test("a source that refuses us (403) is switched off after 3 runs", () => {
  const db = freshDb();
  const refuse = (s, h) => (s.id === 2 ? { http: 403, error: "HTTP 403" } : { http: 200, xml: GOOD(h) });
  runOnce(db, refuse, 0); runOnce(db, refuse, 1);
  assert.equal(disabled(db, 2), null);
  runOnce(db, refuse, 2);
  assert.ok(disabled(db, 2));
});

test("rank_only feeds (headlines only) are not switched off for having no descriptions", () => {
  const h = { source_id: 7, http: 200, items: 20, described: 0, error: null };
  const history = new Map([[7, Array(6).fill(h)]]);
  assert.deepEqual(decideHealth([h], history, new Set(), new Map([[7, "rank_only"]])).disable, []);
  assert.deepEqual(decideHealth([h], history, new Set(), new Map([[7, "primary"]])).disable, [7]);
});

test("one good run resets the count", () => {
  const h = (described, error = null) => ({ source_id: 1, http: 200, described, error });
  const history = new Map([[1, [h(0), h(0), h(5), h(0), h(0), h(0)]]]);
  assert.deepEqual(decideHealth([h(0)], history).disable, []);
});

test("weekly retry: a switched-off source comes back on if it works, else stays off", () => {
  const ok = { source_id: 1, http: 200, described: 4, error: null }, bad = { source_id: 1, http: 500, described: 0, error: "HTTP 500" };
  assert.deepEqual(decideHealth([ok], new Map(), new Set([1])), { disable: [], enable: [1] });
  assert.deepEqual(decideHealth([bad], new Map(), new Set([1])), { disable: [1], enable: [] });
});

test("Retry-After in seconds or as a date", () => {
  const now = new Date("2026-12-27T10:00:00Z");
  assert.equal(retryAfter("120", now), "2026-12-27T10:02:00.000Z");
  assert.equal(retryAfter("Sun, 27 Dec 2026 11:00:00 GMT", now), "2026-12-27T11:00:00.000Z");
  assert.equal(retryAfter(null, now), null);
});

test("/status lists the switched-off source and the last run time", async () => {
  const db = freshDb();
  for (let h = 0; h < 6; h++) runOnce(db, broken, h);
  const d1 = { prepare: (sql) => ({ all: async () => ({ results: db.prepare(sql).all() }) }) };
  const html = renderStatus(await loadStatus(d1));
  assert.match(html, /Switched off \(1\)/);
  assert.match(html, /<li>Broken Feed — Pune/);
  assert.match(html, /Last collection: <b>27 Dec 2026/);
});
