// T7 checks: edition builder, section layout, text lengths, and the /api/edition reader (SQLite stands in for D1).
// Live checks (SPEC §9 tests 2, 3, 10) run when SITE_URL is set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { buildEditions, editionsSql, toStories } from "../collector/editions.mjs";
import { layoutSection, visibleStories, storyText, TARGET } from "../web/js/edition.js";
import { loadEdition } from "../functions/api/edition.js";
import { sentences, words } from "../collector/rules.mjs";

const NOW = new Date("2027-01-02T06:30:00Z");
const ago = (h) => new Date(NOW - h * 3.6e6).toISOString();
const CITIES = [
  { id: "1", name: "Pune", state: "Maharashtra", lat: 18.52, lon: 73.86 },
  { id: "2", name: "Nagpur", state: "Maharashtra", lat: 21.15, lon: 79.09 },
  { id: "3", name: "Nashik", state: "Maharashtra", lat: 20.0, lon: 73.79 },
  { id: "4", name: "Indore", state: "Madhya Pradesh", lat: 22.72, lon: 75.86 },
];
let n = 0;
const story = (o) => ({ id: String(++n), title: `T${n}`, short: "S.", medium: "S. M.", detailed: null, topic: "general", level: "city", cityId: null,
  at: ago(1), rank: 1, image: null, imageCredit: null, publisher: "P", url: "https://p/x", also: [], sources: ["P"], ai: false, coverages: [], ...o });

test("tiers from live data: 8+ own = strong, 1–7 thin (+ state fill), 0 = nearest strong/thin with distance", () => {
  const stories = [
    ...Array.from({ length: 8 }, () => story({ cityId: "1" })),
    story({ cityId: "2", at: ago(60) }),
    story({ level: "india", coverages: ["Maharashtra"] }),
    story({ level: "india", coverages: ["Gujarat"] }),
    story({ level: "world" }),
  ];
  const { editions, tiers } = buildEditions(stories, CITIES, NOW);
  assert.deepEqual([...tiers.values()], ["strong", "thin", "missing", "missing"]);
  assert.equal(editions["1"].stories.length, 8);
  assert.equal(editions["2"].stories.length, 2, "own story + Maharashtra fill");
  assert.equal(editions["2"].stories[1].fill, "Maharashtra");
  assert.deepEqual(editions["4"].city.nearest, { id: "2", name: "Nagpur", km: 376, lat: 21.15, lon: 79.09 }, "nearest strong OR thin city");
  assert.equal(editions["3"].city.nearest.name, "Pune");
  assert.equal(editions._india.stories.length, 2);
  assert.equal(editions._world.stories.length, 1);
});

test("ranking: more outlets first, then newer", () => {
  const { editions } = buildEditions([story({ cityId: "1", rank: 1, at: ago(1) }), story({ cityId: "1", rank: 3, at: ago(20) }), story({ cityId: "1", rank: 1, at: ago(5) })], CITIES, NOW);
  assert.deepEqual(editions["1"].stories.map((s) => s.title), [`T${n - 1}`, `T${n - 2}`, `T${n}`]);
});

test("SPEC test 4: a 40-story section shows all 40, lower-ranked ones one length shorter", () => {
  const forty = Array.from({ length: 40 }, () => story({}));
  const shown = layoutSection(forty, "detailed", TARGET.city);
  assert.equal(shown.length, 40);
  assert.deepEqual([shown[0].len, shown[11].len, shown[12].len, shown[39].len], ["detailed", "detailed", "medium", "medium"]);
  assert.equal(layoutSection(forty, "medium", 12)[20].len, "short");
  assert.equal(layoutSection(forty, "short", 12)[20].len, "short");
});

test("topics: general news always shown; unticked subjects hidden", () => {
  const list = [story({ topic: "general" }), story({ topic: "sports" }), story({ topic: "business" })];
  assert.deepEqual(visibleStories(list, new Set(["sports"])).map((s) => s.topic), ["general", "sports"]);
});

test("Medium adds 'Also reported by'; Detailed falls back to Medium + 'Read more at' (no AI in T7)", () => {
  const s = story({ medium: "Full text here.", also: ["A", "B"], publisher: "TOI", url: "https://toi/x" });
  assert.deepEqual(storyText(s, "medium"), { text: "Full text here.", also: "Also reported by: A, B", readMore: null });
  assert.deepEqual(storyText(s, "detailed").readMore, { publisher: "TOI", url: "https://toi/x" });
});

test("toStories: main publisher is the one whose description is used; others listed as 'also'", () => {
  const row = { id: 9, title: "t", short_text: "s", medium_text: "best", detailed_json: null, image_url: null, image_credit: null, topic: "general", level: "india", city_id: null, published_at: ago(1), rank: 2 };
  const [s] = toStories([{ ...row, url: "u1", description: "shorter", publisher: "A", role: "primary", src_level: "national", coverage: "India", ai_rewrite: "yes" },
    { ...row, url: "u2", description: "best", publisher: "B", role: "primary", src_level: "national", coverage: "India", ai_rewrite: "check" }]);
  assert.equal(s.publisher, "B");
  assert.deepEqual(s.also, ["A"]);
  assert.equal(s.ai, false, "check counts as no");
});

test("big editions are stored in pieces and read back whole by the API", async () => {
  const many = Array.from({ length: 40 }, () => story({ level: "india", medium: "x".repeat(900) }));
  const { editions } = buildEditions([...many, story({ cityId: "1" })], CITIES, NOW);
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  db.exec(editionsSql(editions));
  db.exec(editionsSql(editions));
  assert.ok(db.prepare("SELECT COUNT(*) n FROM editions WHERE city_id LIKE '_india#%'").get().n > 1);
  const d1 = { prepare: (sql) => ({ bind: (...a) => ({ all: async () => ({ results: db.prepare(sql).all(...a) }) }) }) };
  const ed = await loadEdition(d1, "4", "1");
  assert.equal(ed.city.name, "Indore");
  assert.equal(ed.sections.india.length, 40);
  assert.equal((await loadEdition(d1, "999", "1")).city.name, "Pune", "unknown place → its edition city");
});

const SITE = process.env.SITE_URL?.replace(/\/$/, "");
const live = { skip: !SITE && "SITE_URL not set" };
const meta = JSON.parse(readFileSync(new URL("../web/places/meta.json", import.meta.url), "utf8"));
const get = async (city, edition = "") => (await fetch(`${SITE}/api/edition?city=${city}&edition=${edition}`)).json();

test("live SPEC test 2: every city that is strong today has 8+ city stories, all with descriptions", live, async () => {
  let strong = 0;
  for (const e of meta.editions) {
    const ed = await get(e.id);
    if (ed.city.tier !== "strong") continue;
    strong++;
    assert.ok(ed.sections.city.length >= 8, `${e.name}: ${ed.sections.city.length}`);
    assert.ok(ed.sections.city.every((s) => words(s.medium).length >= 8), e.name);
  }
  assert.ok(strong >= 10, `only ${strong} strong cities today`);
});

test("live SPEC test 3: Indore shows the nearest-edition label with a distance", live, async () => {
  const ed = await get("1269743", "1275841");
  assert.equal(ed.city.name, "Indore");
  assert.equal(ed.city.tier, "missing");
  assert.ok(ed.city.nearest?.name && ed.city.nearest.km > 0, JSON.stringify(ed.city));
});

test("live SPEC test 10: 10 sampled stories — Short is one sentence and shorter than Medium", live, async () => {
  const ed = await get(meta.editions[0].id);
  const multi = [...ed.sections.india, ...ed.sections.world].filter((s) => sentences(s.medium).length >= 2).slice(0, 10);
  assert.equal(multi.length, 10);
  for (const s of multi) {
    assert.ok(s.short.length < s.medium.length, s.title);
    assert.ok(sentences(s.short).length === 1 || words(sentences(s.short)[0]).length < 8, s.short);
  }
});
