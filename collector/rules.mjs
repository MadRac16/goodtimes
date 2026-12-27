// Story rules from SPEC §4–§6: per-story filter, dates, de-duplication, topics, city matching, Short/Medium text.
import { normalize } from "../web/js/placekey.js";

export const words = (s) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []);
export const THIN_CITIES = ["Jaipur", "Bhopal", "Patna", "Ranchi", "Dehradun", "Surat", "Vadodara", "Rajkot", "Mysuru", "Nagpur", "Guwahati", "Panaji", "Kanpur", "Prayagraj", "Bhubaneswar", "Ludhiana", "Mangaluru", "Varanasi"];
export const MISSING_CITIES = ["Ahmedabad", "Indore", "Ghaziabad", "Agra", "Nashik", "Faridabad", "Meerut", "Srinagar", "Aurangabad", "Dhanbad", "Amritsar", "Jabalpur", "Gwalior", "Jodhpur", "Raipur", "Kota", "Shimla", "Jammu"];

// Keep a story only if its plain description has 8+ words and is not just the headline.
export function usableDescription(title, description) {
  const t = normalize(title), d = normalize(description);
  if (!d || d === t || words(description).length < 8) return null;
  if (d.startsWith(t) && words(description).length - words(title).length < 8) return null;
  return description;
}

// Future dates become the fetch time; too-old stories are dropped (48 h, or 72 h for thin cities).
export function clampDate(date, fetchedAt, maxHours) {
  const d = date && !isNaN(date) ? date : fetchedAt;
  const when = d > fetchedAt ? fetchedAt : d;
  return (fetchedAt - when) / 3.6e6 > maxHours ? null : when;
}

const STOP = new Set("a an the of in on at to for and or but is are was were be by with from as after over into its it this that his her their says say said new".split(" "));
export const titleTokens = (t) => new Set(normalize(t).split(" ").filter((w) => w.length > 1 && !STOP.has(w)));
export function similarity(a, b) {
  const A = a instanceof Set ? a : titleTokens(a), B = b instanceof Set ? b : titleTokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

const TOPICS = {
  business: { labels: ["business", "economy", "markets", "market", "money", "finance", "companies", "industry", "personal-finance", "stocks"],
    keywords: ["sensex", "nifty", "rbi", "gdp", "inflation", "ipo", "stock market", "shares", "rupee", "economy", "repo rate", "startup", "earnings", "tariff"] },
  technology: { labels: ["technology", "tech", "gadgets", "gadget", "science-technology", "internet", "mobiles"],
    keywords: ["smartphone", "artificial intelligence", "chatgpt", "openai", "cyber", "software", "app store", "iphone", "android", "semiconductor", "5g", "chip"] },
  sports: { labels: ["sports", "sport", "cricket", "football", "hockey", "tennis", "badminton", "athletics", "olympics"],
    keywords: ["cricket", "ipl", "football", "hockey", "tennis", "olympic", "badminton", "kabaddi", "chess", "fifa", "test match", "odi", "t20", "wicket", "grand slam"] },
  entertainment: { labels: ["entertainment", "bollywood", "movies", "movie", "film", "films", "music", "tv", "celebrity", "lifestyle", "web-series", "hollywood"],
    keywords: ["bollywood", "box office", "actor", "actress", "film", "movie", "trailer", "ott", "netflix", "web series", "singer", "album"] },
  science: { labels: ["science", "space", "environment", "climate"],
    keywords: ["isro", "nasa", "scientists", "researchers", "climate change", "spacecraft", "satellite", "species", "fossil", "telescope"] },
  health: { labels: ["health", "fitness", "wellness", "medical", "coronavirus"],
    keywords: ["hospital", "doctors", "disease", "vaccine", "covid", "dengue", "malaria", "cancer", "diabetes", "health", "patients", "aiims", "outbreak"] },
};
const has = (text, kw) => new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(text);

// Publisher's own labels first (category tags, then the section in the link), keywords as backup.
export function tagTopic({ title, description, link, categories = [] }) {
  const labels = categories.map((c) => normalize(c).replace(/ /g, "-"));
  for (const [topic, t] of Object.entries(TOPICS)) if (labels.some((l) => t.labels.includes(l))) return topic;
  let segments = [];
  try { segments = new URL(link).pathname.toLowerCase().split("/").filter(Boolean).slice(0, 3); } catch { /* bad link */ }
  for (const [topic, t] of Object.entries(TOPICS)) if (segments.some((s) => t.labels.includes(s))) return topic;
  const head = normalize(title), body = normalize(words(description).slice(0, 40).join(" "));
  let best = null, bestScore = 0;
  for (const [topic, t] of Object.entries(TOPICS)) {
    const score = t.keywords.reduce((n, kw) => n + (has(head, kw) ? 2 : 0) + (has(body, kw) ? 1 : 0), 0);
    if (score >= 2 && score > bestScore) { best = topic; bestScore = score; }
  }
  return best || "general";
}

// City names and other names, from the place index. Ambiguous other names (shared by 2 cities) are dropped.
export function buildCityMatcher(cities) {
  const owner = new Map();
  for (const c of cities) for (const n of [c.name, ...c.aliases]) {
    const k = normalize(n);
    if (k.length < 4) continue;
    owner.set(k, owner.has(k) && owner.get(k) !== c ? null : c);
  }
  const names = [...owner].filter(([, c]) => c).sort((a, b) => b[0].length - a[0].length);
  return (title, description) => {
    const text = ` ${normalize(title)} ${normalize(words(description).slice(0, 30).join(" "))} `;
    let best = null, at = Infinity;
    for (const [n, c] of names) {
      const i = text.indexOf(` ${n} `);
      if (i >= 0 && i < at) { best = c; at = i; }
    }
    return best;
  };
}

// Short = first sentence; if it has under 8 words, add the next one.
const ABBR = /\b(Mr|Mrs|Ms|Dr|Prof|St|Rs|No|Sr|Jr|Lt|Col|Gen|Govt|Dept|vs|U\.S|U\.K|Inc|Ltd|Co)\.$/i;
export function sentences(text) {
  const out = [];
  let start = 0;
  const re = /[.!?]["'”’)]?(?=\s+["'“‘(]?[A-Z0-9])/g;
  let m;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    if (ABBR.test(text.slice(start, end)) || /\b[A-Z]\.$/.test(text.slice(start, end))) continue;
    out.push(text.slice(start, end).trim());
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}
export function shortText(description) {
  const s = sentences(description);
  if (!s.length) return description;
  return words(s[0]).length < 8 && s[1] ? `${s[0]} ${s[1]}` : s[0];
}
