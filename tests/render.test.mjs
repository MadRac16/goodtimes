// T8 checks: edition rendering (pure HTML functions).
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderEdition, card, timeAgo, TOPICS } from "../web/js/render.js";

const NOW = new Date("2027-01-02T06:30:00Z");
const s = (o = {}) => ({ id: "1", title: "Metro opens", short: "First.", medium: "First. Second.", detailed: null, topic: "general",
  at: "2027-01-02T04:30:00Z", image: "https://img/x.jpg", imageCredit: "TOI", publisher: "TOI", url: "https://toi/x", also: ["HT"], sources: ["TOI", "HT"], ...o });
const data = (city = [s()], extra = {}) => ({ builtAt: "2027-01-02T06:17:00Z", city: { id: "1", name: "Mumbai", tier: "strong", nearest: null, ...extra },
  sections: { city, india: [s({ id: "2", title: "India story" })], world: [] } });
const all = { topics: [...TOPICS], len: "medium" };

test("card: headline links to publisher in a new tab, photo credited, sources and time shown", () => {
  const html = card(s(), "medium", false, NOW);
  assert.match(html, /<a href="https:\/\/toi\/x" target="_blank" rel="noopener noreferrer">Metro opens<\/a>/);
  assert.match(html, /Sources: TOI, HT · 2 h ago · Photo: TOI/);
  assert.match(html, /Also reported by: HT/);
});

test("lengths: Short shows one sentence; Detailed without AI shows Medium + Read more", () => {
  assert.match(card(s(), "short", false, NOW), /<p>First\.<\/p>/);
  assert.doesNotMatch(card(s(), "short", false, NOW), /Also reported by/);
  assert.match(card(s(), "detailed", false, NOW), /Read more at TOI/);
});

test("no photo in the feed → no image at all", () => {
  assert.doesNotMatch(card(s({ image: null }), "medium", false, NOW), /<img|Photo:/);
});

test("feed text cannot inject HTML or unsafe links", () => {
  const html = card(s({ title: "<script>x</script>", url: "javascript:alert(1)", image: "javascript:x" }), "medium", false, NOW);
  assert.doesNotMatch(html, /<script>|javascript:/);
  assert.match(html, /&lt;script&gt;/);
});

test("sections follow topic chips; empty section says so; general news stays with subjects unticked", () => {
  const html = renderEdition(data(), { topics: ["City", "World"], len: "medium" }, null, NOW);
  assert.match(html, /City · Mumbai/);
  assert.doesNotMatch(html, /India story/);
  assert.match(html, /No new World stories this hour\./);
  assert.match(html, /Metro opens/, "general story shown even though no subject chip is on");
  assert.doesNotMatch(renderEdition(data([s({ topic: "sports" })]), { topics: ["City"], len: "medium" }, null, NOW), /Metro opens/);
});

test("fallback banner shows the nearest local edition with distance from the reader's place", () => {
  const d = data([s()], { name: "Indore", tier: "missing", nearest: { id: "9", name: "Bhopal", km: 171, lat: 23.26, lon: 77.41 } });
  const html = renderEdition(d, all, { id: "5", lat: 22.72, lon: 75.86 }, NOW);
  assert.match(html, /Nearest local edition: Bhopal \(≈ 170 km\)/);
  assert.match(html, /City · Bhopal/);
});

test("busy section: first 12 at chosen length, rest one shorter; lead card first", () => {
  const many = Array.from({ length: 20 }, (_, i) => s({ id: String(i) }));
  const html = renderEdition(data(many), { topics: ["City"], len: "medium" }, null, NOW);
  assert.equal((html.match(/data-len="medium"/g) || []).length, 12);
  assert.equal((html.match(/data-len="short"/g) || []).length, 8);
  assert.match(html, /class="card lead"/);
});

test("card label: subject topic, or the section name for general news (as in the mockup)", () => {
  assert.match(card(s(), "medium", false, NOW, "City"), /<span class="tl">City<\/span>/);
  assert.match(card(s({ topic: "sports" }), "medium", false, NOW, "City"), /<span class="tl">Sports<\/span>/);
});

test("time ago", () => {
  assert.equal(timeAgo("2027-01-02T06:25:00Z", NOW), "5 min ago");
  assert.equal(timeAgo("2026-12-30T06:30:00Z", NOW), "3 days ago");
});
