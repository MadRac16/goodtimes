// Builds the city-search index from GeoNames India (CC-BY 4.0) into web/places/*.json.
// Run: npm run build:places   (downloads ~16 MB once into .cache/geonames/)
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { normalize, soundKey, shardOf } from "../web/js/placekey.js";

const ROOT = new URL("../", import.meta.url);
const CACHE = new URL(".cache/geonames/", ROOT);
const OUT = new URL("web/places/", ROOT);
const UA = "GoodTimesBot/1.0 (+https://goodtimes-9sm.pages.dev/about)";
const AREA_KM = 20;
const BIG_POP = 300000;
const SKIP_CODES = new Set(["PPLQ", "PPLH", "PPLW", "PPLCH"]);

// SPEC §6 coverage tiers (strong + thin = cities with a local edition).
const EDITIONS = {
  strong: ["Mumbai", "Delhi", "Kolkata", "Bengaluru", "Chennai", "Hyderabad", "Pune", "Lucknow", "Chandigarh", "Noida", "Gurugram", "Thane", "Kochi", "Thiruvananthapuram", "Vijayawada", "Visakhapatnam", "Puducherry", "Madurai", "Coimbatore", "Tiruchirappalli"],
  thin: ["Jaipur", "Bhopal", "Patna", "Ranchi", "Dehradun", "Surat", "Vadodara", "Rajkot", "Mysuru", "Nagpur", "Guwahati", "Panaji", "Kanpur", "Prayagraj", "Bhubaneswar", "Ludhiana", "Mangaluru", "Varanasi"],
};

async function cached(file) {
  const path = new URL(file, CACHE);
  if (!existsSync(path)) {
    mkdirSync(CACHE, { recursive: true });
    const res = await fetch(`https://download.geonames.org/export/dump/${file}`, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`Download failed: ${file} (HTTP ${res.status})`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  return path;
}

function km(aLat, aLon, bLat, bLon) {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

// Spatial grid (0.25°) so "within 20 km" checks stay fast over 550k places.
// weight(p) > 1 lets bigger cities win over a closer small one (Borivali → Mumbai, not Thane).
function grid(points, weight = () => 1) {
  const g = new Map();
  for (const p of points) {
    const k = `${Math.floor(p.lat * 4)},${Math.floor(p.lon * 4)}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(p);
  }
  return (lat, lon, maxKm) => {
    let best = null, bestScore = Infinity;
    const cy = Math.floor(lat * 4), cx = Math.floor(lon * 4);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const p of g.get(`${cy + dy},${cx + dx}`) || []) {
        const d = km(lat, lon, p.lat, p.lon);
        const score = d / weight(p);
        if (d <= maxKm && score < bestScore) { best = p; bestScore = score; }
      }
    }
    return best ? { p: best } : null;
  };
}

const LATIN = /^[A-Za-z][A-Za-z .'()-]{1,39}$/;
const plain = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

function aliasesFor(display, ascii, alternates) {
  const seen = new Set([normalize(display)]);
  const out = [];
  for (const raw of [ascii, ...alternates.split(",")]) {
    const a = plain(raw.trim());
    const n = normalize(a);
    if (!LATIN.test(a) || seen.has(n)) continue;
    seen.add(n);
    out.push(a);
  }
  return out;
}

async function main() {
  const zip = new AdmZip(fileURLToPath(await cached("IN.zip")));
  const text = zip.getEntry("IN.txt").getData().toString("utf8");
  const statesTxt = readFileSync(await cached("admin1CodesASCII.txt"), "utf8");
  const stateNames = Object.fromEntries(statesTxt.split("\n").filter((l) => l.startsWith("IN.")).map((l) => {
    const [code, name] = l.split("\t");
    return [code.slice(3), name];
  }));

  const all = [];
  for (const line of text.split("\n")) {
    const f = line.split("\t");
    if (f[6] !== "P" || SKIP_CODES.has(f[7])) continue;
    const name = /^[\x20-\x7e]+$/.test(f[1]) ? f[1] : f[2];
    all.push({ id: Number(f[0]), name, ascii: f[2], alt: f[3], lat: +f[4], lon: +f[5], state: f[10], pop: Number(f[14]) || 0 });
  }

  // Resolve the 38 edition cities: highest-population match on name or alternate name.
  const editions = [];
  for (const [tier, names] of Object.entries(EDITIONS)) {
    for (const n of names) {
      const key = normalize(n);
      const hit = all
        .filter((p) => normalize(p.name) === key || normalize(p.ascii) === key || p.alt.split(",").some((a) => normalize(plain(a)) === key))
        .sort((a, b) => b.pop - a.pop)[0];
      if (!hit) throw new Error(`Edition city not found in GeoNames: ${n}`);
      hit.name = n;
      editions.push({ id: hit.id, name: n, tier, state: stateNames[hit.state], lat: hit.lat, lon: hit.lon, p: hit });
    }
  }
  const editionIds = new Set(editions.map((e) => e.id));

  // Hand-made extras: rename a nearby GeoNames place to the common spelling, or add a missing place.
  const extras = readFileSync(new URL("data/place_extras.csv", ROOT), "utf8").trim().split(/\r?\n/).slice(1).map((l) => {
    const [name, aliases, lat, lon, state, parent] = l.split(",");
    return { name, aliases: aliases ? aliases.split(";") : [], lat: +lat, lon: +lon, state, parent };
  });
  let nextExtraId = -1;
  for (const x of extras) {
    const parentId = x.parent ? editions.find((e) => e.name === x.parent)?.id : undefined;
    if (x.parent && !parentId) throw new Error(`place_extras.csv: unknown parent edition "${x.parent}"`);
    const key = normalize(x.name);
    const near = all.find((p) => p.state === x.state && km(p.lat, p.lon, x.lat, x.lon) < 5 &&
      [p.name, p.ascii, ...p.alt.split(",")].some((a) => normalize(plain(a)) === key));
    if (near) {
      near.alt = `${near.name},${near.alt},${x.aliases.join(",")}`;
      near.name = x.name;
      near.featured = true;
      near.parentOverride = parentId;
    } else {
      all.push({ id: nextExtraId--, name: x.name, ascii: x.name, alt: x.aliases.join(","), lat: x.lat, lon: x.lon, state: x.state, pop: 0, featured: true, parentOverride: parentId });
    }
  }

  const nearAnchor = grid([...editions.map((e) => e.p), ...all.filter((p) => p.pop >= BIG_POP)]);
  const nearEdition = grid(editions.map((e) => e.p), (p) => Math.max(1, p.pop) ** 0.25);
  const kept = all.filter((p) => p.pop > 0 || p.id < 0 || nearAnchor(p.lat, p.lon, AREA_KM));

  // Merge duplicates: same name and state within 15 km; keep the edition city or the most populous.
  const byKey = new Map();
  for (const p of kept.sort((a, b) => (editionIds.has(b.id) - editionIds.has(a.id)) || b.pop - a.pop)) {
    const key = `${normalize(p.name)}|${p.state}`;
    const list = byKey.get(key) || [];
    const dup = list.find((q) => km(p.lat, p.lon, q.lat, q.lon) < 15);
    if (dup) { dup.alt += `,${p.ascii},${p.alt}`; continue; }
    list.push(p);
    byKey.set(key, list);
  }
  const places = [...byKey.values()].flat();

  const shards = new Map();
  const usedStates = new Set();
  for (const p of places) {
    const aliases = aliasesFor(p.name, p.ascii, p.alt);
    const parent = editionIds.has(p.id) ? 0 : p.parentOverride || nearEdition(p.lat, p.lon, AREA_KM)?.p.id || 0;
    const entry = [p.id, p.name, p.state, p.pop, +p.lat.toFixed(3), +p.lon.toFixed(3), parent, aliases, soundKey(p.name)];
    if (p.featured) entry.push(1);
    usedStates.add(p.state);
    for (const s of new Set([p.name, ...aliases].map(shardOf).filter(Boolean))) {
      if (!shards.has(s)) shards.set(s, []);
      shards.get(s).push(entry);
    }
  }

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  for (const [s, list] of shards) writeFileSync(new URL(`${s}.json`, OUT), JSON.stringify(list.sort((a, b) => b[3] - a[3])));
  writeFileSync(new URL("meta.json", OUT), JSON.stringify({
    built: new Date().toISOString().slice(0, 10),
    credit: "Place data: GeoNames (geonames.org), CC-BY 4.0",
    entry: ["id", "name", "state", "pop", "lat", "lon", "parentId", "aliases", "soundKey", "featured (optional)"],
    states: Object.fromEntries([...usedStates].sort().map((c) => [c, stateNames[c] || c])),
    editions: editions.map(({ p, ...e }) => e),
  }));

  const total = readdirSync(OUT).reduce((n, f) => n + statSync(new URL(f, OUT)).size, 0);
  console.log(`places ${places.length} | shards ${shards.size} | editions ${editions.length} | total ${(total / 1048576).toFixed(2)} MB`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
