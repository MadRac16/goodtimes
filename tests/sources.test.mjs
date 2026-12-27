// T4 checks: sources.csv loader, run against a real SQLite copy of the D1 schema.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { readSources, buildSql, parseCsv, SELECT_COLLECTABLE, aiAllowed } from "../scripts/load-sources.mjs";

const root = new URL("../", import.meta.url);
const csv = readFileSync(new URL("sources.csv", root), "utf8");
const freshDb = () => { const db = new DatabaseSync(":memory:"); db.exec(readFileSync(new URL("db/schema.sql", root), "utf8")); return db; };
const count = (db, sql) => db.prepare(`SELECT COUNT(*) AS n FROM (${sql})`).get().n;

test("loads all 105 rows; only active/retry rows with a feed are collected", () => {
  const db = freshDb();
  db.exec(buildSql(readSources(csv)));
  assert.equal(count(db, "SELECT * FROM sources"), 105);
  const picked = db.prepare(SELECT_COLLECTABLE).all();
  assert.equal(picked.length, 99);
  assert.ok(picked.every((s) => ["active", "retry"].includes(s.status) && s.feed_url));
});

test("reloading updates rows instead of duplicating them", () => {
  const db = freshDb();
  const sql = buildSql(readSources(csv));
  db.exec(sql);
  const ids = db.prepare("SELECT id FROM sources ORDER BY id").all();
  db.exec(sql);
  assert.deepEqual(db.prepare("SELECT id FROM sources ORDER BY id").all(), ids);
});

test("a health-disabled source stays out after a reload; a removed row becomes disabled", () => {
  const db = freshDb();
  const sources = readSources(csv);
  db.exec(buildSql(sources));
  db.exec("UPDATE sources SET health_disabled_at = '2026-12-27T10:00Z' WHERE id = 1");
  db.exec(buildSql(sources.slice(0, -1)));
  const last = sources.at(-1);
  const lastWasPicked = ["active", "retry"].includes(last.status) && last.feed_url ? 1 : 0;
  assert.equal(count(db, SELECT_COLLECTABLE), 99 - 1 - lastWasPicked);
  assert.equal(db.prepare("SELECT health_disabled_at FROM sources WHERE id = 1").get().health_disabled_at, "2026-12-27T10:00Z");
  assert.equal(db.prepare("SELECT status FROM sources WHERE key = ?").get(last.key).status, "disabled");
});

test("bad rows stop the load with a plain message", () => {
  const header = "country,level,coverage,publisher,feed_url,role,status,ai_rewrite,photo,notes\n";
  assert.throws(() => readSources(header + "IN,city,Pune,X,https://x/rss,primary,live,yes,none,\n"), /row 2 \(X\): status "live"/);
  assert.throws(() => readSources(header + "IN,city,Pune,X,,primary,active,yes,none,\n"), /feed_url is required/);
});

test("CSV fields with commas and quotes are read correctly", () => {
  assert.deepEqual(parseCsv('a,"b, c","say ""hi"""\n'), [["a", "b, c", 'say "hi"']]);
});

test("ai_rewrite 'check' is treated as no", () => {
  assert.equal(aiAllowed({ ai_rewrite: "check" }), false);
  assert.equal(aiAllowed({ ai_rewrite: "yes" }), true);
});
