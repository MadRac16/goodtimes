// T5 checks: feed parsing, story rules and the D1 writer, on sample feeds (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseFeed } from "../collector/feeds.mjs";
import { usableDescription, clampDate, similarity, tagTopic, shortText, words } from "../collector/rules.mjs";
import { processRun } from "../collector/process.mjs";
import { loadCities } from "../collector/cities.mjs";
import { USER_AGENT } from "../collector/run.mjs";

const NOW = new Date("2026-12-27T12:00:00Z");
const hoursAgo = (h) => new Date(NOW - h * 3.6e6).toUTCString();
const LONG = "Officials said the new metro line will open next month after final safety checks are completed by the authority.";

const rss = (items) => `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>T</title>${items.map((i) => `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${i.date}</pubDate>${i.cat ? `<category>${i.cat}</category>` : ""}<description><![CDATA[${i.desc}]]></description></item>`).join("")}</channel></rss>`;

test("RSS: photo inside the description is read, HTML stripped, entities decoded (TOI style)", () => {
  const [it] = parseFeed(rss([{ title: "Metro &amp; more", link: "https://toi.example/city/1.cms", date: hoursAgo(1), desc: `<a href="x"><img src="https://img.example/p.jpg" /></a>Officials&nbsp;said it&#8217;s ready. More text here today.` }]));
  assert.equal(it.title, "Metro & more");
  assert.equal(it.image, "https://img.example/p.jpg");
  assert.equal(it.description, "Officials said it’s ready. More text here today.");
});

test("Atom and RDF feeds are read", () => {
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>A</title><link rel="alternate" href="https://a.example/1"/><updated>2026-12-27T10:00:00Z</updated><summary>${LONG}</summary></entry></feed>`;
  const rdf = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"><item><title>R</title><link>https://r.example/1</link><dc:date>2026-12-27T10:00:00Z</dc:date><description>${LONG}</description></item></rdf:RDF>`;
  assert.equal(parseFeed(atom)[0].link, "https://a.example/1");
  assert.equal(parseFeed(rdf)[0].date.toISOString(), "2026-12-27T10:00:00.000Z");
});

test("per-story filter: 8+ words and not just the headline", () => {
  assert.equal(usableDescription("Metro opens", "Metro opens today in the city"), null);
  assert.equal(usableDescription("Metro opens", "Metro opens"), null);
  assert.equal(usableDescription("Metro opens", LONG), LONG);
});

test("dates: future becomes fetch time; older than 48 h dropped (72 h for thin cities)", () => {
  assert.equal(clampDate(new Date(NOW.getTime() + 3.6e6), NOW, 48).getTime(), NOW.getTime());
  assert.equal(clampDate(new Date(hoursAgo(50)), NOW, 48), null);
  assert.ok(clampDate(new Date(hoursAgo(50)), NOW, 72));
});

test("topics: publisher label, then link section, then keywords, else general", () => {
  assert.equal(tagTopic({ title: "x", description: "", link: "https://e/a", categories: ["Cricket"] }), "sports");
  assert.equal(tagTopic({ title: "x", description: "", link: "https://e/business/markets/1" }), "business");
  assert.equal(tagTopic({ title: "Dengue cases rise as hospital beds fill up", description: "", link: "https://e/city/1" }), "health");
  assert.equal(tagTopic({ title: "Road repairs begin", description: LONG, link: "https://e/city/1" }), "general");
});

test("Short = first sentence; adds the next one when the first is under 8 words; no split after Dr.", () => {
  assert.equal(shortText("Rain hits Mumbai. Trains were delayed by up to forty minutes on Monday morning. More later."), "Rain hits Mumbai. Trains were delayed by up to forty minutes on Monday morning.");
  assert.equal(shortText("Dr. Rao said the new wing of the hospital will open on Monday. It has 200 beds."), "Dr. Rao said the new wing of the hospital will open on Monday.");
});

test("headline similarity ≥ 0.6 merges reworded copies", () => {
  assert.ok(similarity("Mumbai metro line 3 opens to public", "Mumbai Metro Line 3 opens to the public today") >= 0.6);
  assert.ok(similarity("Mumbai metro line 3 opens", "Pune water cut announced") < 0.6);
});

test("collector identifies itself honestly", () => assert.match(USER_AGENT, /^GoodTimesBot\/1\.0 \(\+https:\/\/.+\/about\)$/));

test("one run: merges, city matching, rank_only boost only, health rows, and no story under 8 words", () => {
  const cities = loadCities();
  const src = (id, level, coverage, role = "primary") => ({ id, level, coverage, role, publisher: `P${id}` });
  const feeds = [
    { source: src(1, "city", "Mumbai"), fetchedAt: NOW, http: 200, xml: rss([
      { title: "Mumbai metro line 3 opens to public", link: "https://a/1", date: hoursAgo(2), desc: LONG },
      { title: "Short one", link: "https://a/2", date: hoursAgo(2), desc: "Too short to keep." },
      { title: "Old news item", link: "https://a/3", date: hoursAgo(60), desc: LONG }]) },
    { source: src(2, "national", "India"), fetchedAt: NOW, http: 200, xml: rss([
      { title: "Mumbai Metro Line 3 opens to the public today", link: "https://b/1", date: hoursAgo(1), desc: LONG + " Extra detail for readers." },
      { title: "Bombay High Court orders fresh survey of old buildings", link: "https://b/2", date: hoursAgo(3), desc: LONG },
      { title: "Monsoon session ends in Parliament", link: "https://b/3", date: hoursAgo(3), desc: `${LONG} ${LONG} ${LONG} Pune was also mentioned late.` }]) },
    { source: src(3, "national", "India", "rank_only"), fetchedAt: NOW, http: 200, xml: rss([
      { title: "Mumbai metro line 3 opens to public", link: "https://c/1", date: hoursAgo(1), desc: "x" },
      { title: "Unrelated rank only story here", link: "https://c/2", date: hoursAgo(1), desc: LONG }]) },
    { source: src(4, "city", "Pune"), fetchedAt: NOW, http: 403, error: "HTTP 403" },
  ];
  const { sql, health } = processRun(feeds, { stories: [], urls: new Set() }, cities, NOW);
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  db.exec("INSERT INTO sources (id, key, country, level, publisher, feed_url, role, status, ai_rewrite) VALUES (1,'a','IN','city','P1','https://a','primary','active','yes'),(2,'b','IN','national','P2','https://b','primary','active','yes'),(3,'c','IN','national','P3','https://c','rank_only','active','no'),(4,'d','IN','city','P4','https://d','primary','active','no')");
  db.exec(sql);

  const stories = db.prepare("SELECT * FROM stories ORDER BY title").all();
  assert.deepEqual(stories.map((s) => s.title), ["Bombay High Court orders fresh survey of old buildings", "Monsoon session ends in Parliament", "Mumbai Metro Line 3 opens to the public today"]);
  const metro = stories.find((s) => /^Mumbai metro/i.test(s.title));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM story_sources WHERE story_id = ?").get(metro.id).n, 3, "2 primary + 1 rank_only");
  assert.equal(metro.rank, 3);
  assert.match(metro.medium_text, /Extra detail/, "best (longest) description kept");
  assert.equal(stories.find((s) => s.title.startsWith("Bombay")).city_id, cities.byName.get("Mumbai").id, "alias Bombay → Mumbai");
  assert.equal(stories.find((s) => s.title.startsWith("Monsoon")).city_id, null, "city named after word 30 is ignored");
  assert.ok(stories.every((s) => words(s.medium_text).length >= 8));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM source_health").get().n, 4);
  assert.equal(health.find((h) => h.source_id === 4).http, 403);
});

test("re-running with the same feeds adds nothing new", () => {
  const cities = loadCities();
  const feed = { source: { id: 1, level: "city", coverage: "Mumbai", role: "primary", publisher: "P1" }, fetchedAt: NOW, http: 200,
    xml: rss([{ title: "Mumbai metro line 3 opens to public", link: "https://a/1", date: hoursAgo(2), desc: LONG }]) };
  const r = processRun([feed], { stories: [], urls: new Set(["https://a/1"]) }, cities, NOW);
  assert.equal(r.stats.newStories, 0);
});
