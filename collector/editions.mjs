// Edition builder (T7): ready-made City sections for the 56 SPEC §6 cities, plus shared India and World sections.
import { km } from "../web/js/search.js";
import { MAX_PER_SECTION, SUBJECTS } from "../web/js/edition.js";
import { aiAllowed } from "../scripts/load-sources.mjs";

export const STRONG_MIN = 8;
const SOUTH = ["Andhra Pradesh", "Telangana", "Tamil Nadu", "Kerala", "Karnataka", "Puducherry"];
const NORTHEAST = ["Assam", "Meghalaya", "Tripura", "Manipur", "Mizoram", "Nagaland", "Arunachal Pradesh", "Sikkim"];
const regionsOf = (state) => [state, ...(SOUTH.includes(state) ? ["South India"] : []), ...(NORTHEAST.includes(state) ? ["Northeast India"] : [])];

// rows: one per story × source (stories joined with story_sources and sources).
export function toStories(rows) {
  const byId = new Map();
  for (const r of rows) {
    let s = byId.get(r.id);
    if (!s) {
      s = { id: r.id, title: r.title, short: r.short_text, medium: r.medium_text, detailed: r.detailed_json ? JSON.parse(r.detailed_json) : null,
        image: r.image_url, imageCredit: r.image_credit, topic: r.topic, level: r.level, cityId: r.city_id, at: r.published_at, rank: r.rank, links: [] };
      byId.set(r.id, s);
    }
    s.links.push({ publisher: r.publisher, url: r.url, description: r.description, role: r.role, level: r.src_level, coverage: r.coverage, ai: aiAllowed(r) });
  }
  return [...byId.values()].map((s) => {
    const main = s.links.find((l) => l.description === s.medium) || s.links.find((l) => l.role === "primary") || s.links[0];
    const publishers = [...new Set([main.publisher, ...s.links.map((l) => l.publisher)])];
    return {
      id: String(s.id), title: s.title, short: s.short, medium: s.medium, detailed: s.detailed, topic: s.topic, level: s.level,
      cityId: s.cityId, at: s.at, rank: s.rank, image: s.image, imageCredit: s.imageCredit,
      publisher: main.publisher, url: main.url, also: publishers.slice(1), sources: publishers,
      ai: s.links.every((l) => l.ai), coverages: s.links.filter((l) => l.level === "regional").map((l) => l.coverage),
    };
  });
}

// More outlets first, then newer.
export const byRank = (a, b) => b.rank - a.rank || (b.at > a.at ? 1 : b.at < a.at ? -1 : 0);

// Keep the top 40 overall plus the top 40 of each subject, so topic filters still have enough stories.
function capSection(stories) {
  const keep = new Set(stories.slice(0, MAX_PER_SECTION));
  for (const t of SUBJECTS) stories.filter((s) => s.topic === t).slice(0, MAX_PER_SECTION).forEach((s) => keep.add(s));
  return stories.filter((s) => keep.has(s));
}
const strip = ({ cityId, level, coverages, rank, ...s }) => s;

/**
 * @param stories  output of toStories
 * @param cities   [{id, name, state, lat, lon}] — the 56 cities
 */
export function buildEditions(stories, cities, now = new Date()) {
  const since = (h) => new Date(now - h * 3.6e6).toISOString();
  const fresh48 = stories.filter((s) => s.at >= since(48)).sort(byRank);
  const fresh72 = stories.filter((s) => s.at >= since(72)).sort(byRank);

  const own48 = new Map(cities.map((c) => [c.id, fresh48.filter((s) => s.cityId === c.id)]));
  const tierOf = (c) => (own48.get(c.id).length >= STRONG_MIN ? "strong" : fresh72.some((s) => s.cityId === c.id) ? "thin" : "missing");
  const tiers = new Map(cities.map((c) => [c.id, tierOf(c)]));

  const citySection = new Map();
  for (const c of cities) {
    if (tiers.get(c.id) === "strong") citySection.set(c.id, own48.get(c.id).map((s) => ({ ...s, fill: null })));
    if (tiers.get(c.id) === "thin") {
      const own = fresh72.filter((s) => s.cityId === c.id);
      const areas = regionsOf(c.state);
      const fill = fresh72.filter((s) => s.cityId !== c.id && s.level !== "world" && s.coverages.some((cv) => areas.includes(cv)));
      citySection.set(c.id, [...own.map((s) => ({ ...s, fill: null })), ...fill.map((s) => ({ ...s, fill: s.coverages.find((cv) => areas.includes(cv)) }))]);
    }
  }

  const editions = {};
  const builtAt = now.toISOString();
  for (const c of cities) {
    const tier = tiers.get(c.id);
    let section = citySection.get(c.id), nearest = null;
    if (tier === "missing") {
      const options = cities.filter((o) => tiers.get(o.id) !== "missing");
      const best = options.reduce((b, o) => (!b || km(c.lat, c.lon, o.lat, o.lon) < km(c.lat, c.lon, b.lat, b.lon) ? o : b), null);
      if (best) {
        nearest = { id: best.id, name: best.name, km: Math.round(km(c.lat, c.lon, best.lat, best.lon)), lat: best.lat, lon: best.lon };
        section = citySection.get(best.id);
      }
    }
    editions[c.id] = { builtAt, city: { id: c.id, name: c.name, state: c.state, tier, nearest }, stories: capSection(section || []).map(strip) };
  }
  editions._india = { builtAt, stories: capSection(fresh48.filter((s) => s.level === "india")).map(strip) };
  editions._world = { builtAt, stories: capSection(fresh48.filter((s) => s.level === "world")).map(strip) };
  return { editions, tiers };
}

// D1 allows 100 KB per statement (and a Windows command line ~32 KB), so each edition is stored as
// pieces "<id>#0", "<id>#1", … of about 20 KB each.
export const PIECE_CHARS = 20000;
export function editionsSql(editions) {
  const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;
  const out = [];
  for (const [id, e] of Object.entries(editions)) {
    const json = JSON.stringify(e);
    out.push(`DELETE FROM editions WHERE city_id >= ${lit(`${id}#`)} AND city_id < ${lit(`${id}$`)};`);
    for (let i = 0, n = 0; i < json.length; i += PIECE_CHARS, n++) {
      out.push(`INSERT INTO editions (city_id, built_at, json) VALUES (${lit(`${id}#${n}`)}, ${lit(e.builtAt)}, ${lit(json.slice(i, i + PIECE_CHARS))});`);
    }
  }
  return out.join("\n");
}

// Joins the pieces of one edition back together (used by the API and tests).
export function joinPieces(rows, id) {
  const mine = rows.filter((r) => r.city_id.startsWith(`${id}#`)).sort((a, b) => Number(a.city_id.split("#")[1]) - Number(b.city_id.split("#")[1]));
  return mine.length ? JSON.parse(mine.map((r) => r.json).join("")) : null;
}

export const EDITION_ROWS_SQL = (sinceIso) => `SELECT s.id, s.title, s.short_text, s.medium_text, s.detailed_json, s.image_url, s.image_credit, s.topic, s.level,
  s.city_id, s.published_at, s.rank, ss.url, ss.description, so.publisher, so.role, so.level AS src_level, so.coverage, so.ai_rewrite
  FROM stories s JOIN story_sources ss ON ss.story_id = s.id JOIN sources so ON so.id = ss.source_id WHERE s.published_at >= '${sinceIso}'`;
