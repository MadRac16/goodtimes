// Turns fetched feeds into SQL for D1: stories, story_sources, source_health, and pruning. Pure (no network).
import { createHash } from "node:crypto";
import { parseFeed } from "./feeds.mjs";
import { usableDescription, clampDate, titleTokens, similarity, tagTopic, shortText, words, THIN_CITIES } from "./rules.mjs";

export const KEEP_DAYS = 4;
export const HEALTH_KEEP_DAYS = 14;
const SIM = 0.6;
const LEVEL = { city: "city", regional: "india", national: "india", international: "world" };

const storyId = (url) => parseInt(createHash("sha1").update(url).digest("hex").slice(0, 12), 16);
const lit = (v) => (v == null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const better = (a, b) => (b && (!a || words(b).length > words(a).length) ? b : a);

/**
 * @param fetched  [{ source, fetchedAt: Date, http, xml?, error? }]
 * @param existing { stories: [{id,title,short_text,medium_text,image_url,image_credit,city_id,level,published_at,rank}], urls: Set<string> }
 * @param cities   { byName: Map<name, {id,name}>, match(title, description) → city|null, thin: Set<id> }
 */
export function processRun(fetched, existing, cities, now = new Date()) {
  const health = [];
  const candidates = [];
  for (const f of fetched) {
    const h = { source_id: f.source.id, run_at: now.toISOString(), http: f.http ?? null, items: 0, described: 0, newest_hours: null, error: f.error ?? null, retry_after: f.retryAfter ?? null };
    health.push(h);
    if (!f.xml) continue;
    let items;
    try { items = parseFeed(f.xml); } catch (e) { h.error = e.message.slice(0, 200); continue; }
    h.items = items.length;
    for (const item of items) {
      const desc = usableDescription(item.title, item.description);
      if (desc) h.described++;
      if (item.date && !isNaN(item.date)) {
        const age = Math.max(0, (f.fetchedAt - item.date) / 3.6e6);
        h.newest_hours = h.newest_hours == null ? age : Math.min(h.newest_hours, age);
      }
      if (f.source.role === "primary" && !desc) continue;
      const city = f.source.level === "city" ? cities.byName.get(f.source.coverage) ?? null
        : ["regional", "national"].includes(f.source.level) ? cities.match(item.title, desc || item.description) : null;
      const when = clampDate(item.date, f.fetchedAt, city && cities.thin.has(city.id) ? 72 : 48);
      if (!when) continue;
      candidates.push({ source: f.source, item, desc, city, when, tokens: titleTokens(item.title) });
    }
    if (h.newest_hours != null) h.newest_hours = Math.round(h.newest_hours * 10) / 10;
  }

  // Primary sources first (newest first) so rank_only items can only boost existing stories.
  candidates.sort((a, b) => (a.source.role === "primary" ? 0 : 1) - (b.source.role === "primary" ? 0 : 1) || b.when - a.when);
  const pool = existing.stories.map((s) => ({ ...s, tokens: titleTokens(s.title), when: new Date(s.published_at), isNew: false, touched: false, links: [] }));
  const seenUrls = new Set(existing.urls);
  for (const c of candidates) {
    if (seenUrls.has(c.item.link)) continue;
    seenUrls.add(c.item.link);
    const match = pool.find((s) => Math.abs(s.when - c.when) <= 24 * 3.6e6 && similarity(s.tokens, c.tokens) >= SIM
      && !s.links.some((l) => l.source_id === c.source.id));
    const link = { source_id: c.source.id, url: c.item.link, description: c.source.role === "primary" ? c.desc : null };
    if (match) {
      match.links.push(link);
      match.rank = (match.rank || 1) + 1;
      match.touched = true;
      if (c.source.role === "primary") {
        const best = better(match.medium_text, c.desc);
        if (best !== match.medium_text) { match.medium_text = best; match.short_text = shortText(best); }
        if (!match.image_url && c.item.image) { match.image_url = c.item.image; match.image_credit = c.source.publisher; }
        if (!match.city_id && c.city) match.city_id = c.city.id;
      }
      continue;
    }
    if (c.source.role !== "primary") continue;
    pool.push({
      id: storyId(c.item.link), title: c.item.title, short_text: shortText(c.desc), medium_text: c.desc,
      image_url: c.item.image, image_credit: c.item.image ? c.source.publisher : null,
      topic: tagTopic({ ...c.item, description: c.desc }), level: LEVEL[c.source.level], city_id: c.city?.id ?? null,
      published_at: c.when.toISOString(), first_seen: now.toISOString(), rank: 1,
      tokens: c.tokens, when: c.when, isNew: true, touched: true, links: [link],
    });
  }

  const sql = [];
  let newStories = 0, merged = 0;
  for (const s of pool.filter((x) => x.touched)) {
    if (s.isNew) {
      newStories++;
      sql.push(`INSERT OR IGNORE INTO stories (id, title, short_text, medium_text, image_url, image_credit, topic, level, city_id, published_at, first_seen, rank) VALUES (${[s.id, s.title, s.short_text, s.medium_text, s.image_url, s.image_credit, s.topic, s.level, s.city_id, s.published_at, s.first_seen, s.rank].map(lit).join(", ")});`);
    } else {
      merged++;
      sql.push(`UPDATE stories SET short_text = ${lit(s.short_text)}, medium_text = ${lit(s.medium_text)}, image_url = ${lit(s.image_url)}, image_credit = ${lit(s.image_credit)}, city_id = ${lit(s.city_id)}, rank = ${s.rank} WHERE id = ${s.id};`);
    }
    for (const l of s.links) sql.push(`INSERT OR IGNORE INTO story_sources (story_id, source_id, url, description) VALUES (${[s.id, l.source_id, l.url, l.description].map(lit).join(", ")});`);
  }
  for (const h of health) sql.push(`INSERT OR REPLACE INTO source_health (source_id, run_at, http, items, described, newest_hours, error, retry_after) VALUES (${[h.source_id, h.run_at, h.http, h.items, h.described, h.newest_hours, h.error, h.retry_after].map(lit).join(", ")});`);
  const cutoff = new Date(now - KEEP_DAYS * 864e5).toISOString();
  sql.push(`DELETE FROM story_sources WHERE story_id IN (SELECT id FROM stories WHERE first_seen < ${lit(cutoff)});`);
  sql.push(`DELETE FROM stories WHERE first_seen < ${lit(cutoff)};`);
  sql.push(`DELETE FROM source_health WHERE run_at < ${lit(new Date(now - HEALTH_KEEP_DAYS * 864e5).toISOString())};`);

  return { sql: sql.join("\n"), stats: { feeds: fetched.length, ok: fetched.filter((f) => f.xml).length, candidates: candidates.length, newStories, merged }, health };
}

export { THIN_CITIES };
