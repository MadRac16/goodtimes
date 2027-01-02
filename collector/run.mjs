// Hourly collector entry point. Locally uses the wrangler login; in GitHub Actions (T6) uses
// CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID secrets, which wrangler reads automatically.
// Run: npm run collect   (add -- --dry-run to fetch and process without writing)
import { writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SELECT_COLLECTABLE } from "../scripts/load-sources.mjs";
import { processRun, KEEP_DAYS } from "./process.mjs";
import { loadCities } from "./cities.mjs";
import { decideHealth, healthSql, retryAfter, RETRY_DAYS, BAD_RUNS } from "./health.mjs";
import { toStories, buildEditions, editionsSql, EDITION_ROWS_SQL } from "./editions.mjs";

async function buildAndWriteEditions(dry) {
  const rows = query(EDITION_ROWS_SQL(new Date(Date.now() - 72 * 3.6e6).toISOString()));
  const { editions, tiers } = buildEditions(toStories(rows), loadCities().list);
  const count = (t) => [...tiers.values()].filter((x) => x === t).length;
  const sql = editionsSql(editions);
  const biggest = Math.max(...sql.split("\n").map((l) => l.length));
  console.log(`Editions: ${Object.keys(editions).length} · strong ${count("strong")}, thin ${count("thin")}, missing ${count("missing")} · ${sql.split("\n").filter((l) => l.startsWith("INSERT")).length} pieces, largest ${Math.round(biggest / 1024)} KB`);
  if (biggest > 95000) throw new Error("An edition row is over D1's 100 KB statement limit");
  if (!dry) writeSql(sql);
  return editions;
}

export const USER_AGENT = "GoodTimesBot/1.0 (+https://goodtimes-9sm.pages.dev/about)";
const ROOT = new URL("../", import.meta.url);
const WRANGLER = fileURLToPath(new URL("node_modules/wrangler/bin/wrangler.js", ROOT));
const CONCURRENCY = 6;
const TIMEOUT_MS = 15000;

function d1(args) {
  try {
    return execFileSync(process.execPath, [WRANGLER, "d1", "execute", "goodtimes", "--remote", "--yes", "--config", "worker/wrangler.toml", ...args, "--json"],
      { cwd: fileURLToPath(ROOT), encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  } catch (e) {
    let detail = e.stderr || e.message;
    try { const j = JSON.parse(e.stdout); detail = [j.error.text, ...(j.error.notes || []).map((n) => n.text)].join(" — "); } catch { /* not JSON */ }
    throw new Error(`Database step failed: ${detail}`);
  }
}
const query = (sql) => JSON.parse(d1(["--command", sql.replace(/\s+/g, " ")]))[0].results;

// The GitHub schedule is only a backup for the Cloudflare trigger: skip if a run already happened recently.
export const shouldSkip = (lastRunIso, now, minutes) => Boolean(lastRunIso) && now - new Date(lastRunIso) < minutes * 6e4;

async function fetchFeed(source) {
  const fetchedAt = new Date();
  try {
    const res = await fetch(source.feed_url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      res.body?.cancel();
      return { source, fetchedAt, http: res.status, error: `HTTP ${res.status}`, retryAfter: res.status === 429 ? retryAfter(res.headers.get("retry-after"), fetchedAt) : null };
    }
    return { source, fetchedAt, http: res.status, xml: await res.text() };
  } catch (e) {
    return { source, fetchedAt, http: null, error: (e.name === "TimeoutError" ? "Timed out" : e.message).slice(0, 200) };
  }
}

// Bulk upload first; if that path is blocked (e.g. a network proxy), send the same statements in small pieces.
function writeSql(sql) {
  mkdirSync(new URL(".cache/", ROOT), { recursive: true });
  const file = fileURLToPath(new URL(".cache/collect.sql", ROOT));
  writeFileSync(file, sql);
  try { d1(["--file", file]); return "bulk"; } catch (e) { console.log(`Bulk upload failed (${e.message.slice(0, 120)}); sending in pieces.`); }
  const LIMIT = 24000;
  let chunk = "", pieces = 0;
  const flush = () => { if (chunk) { d1(["--command", chunk]); pieces++; chunk = ""; } };
  for (const stmt of sql.split(/;\n/).map((s) => s.trim()).filter(Boolean)) {
    const s = stmt.endsWith(";") ? stmt : `${stmt};`;
    if (chunk.length + s.length > LIMIT) flush();
    chunk += `${s}\n`;
  }
  flush();
  return `${pieces} pieces`;
}

export async function fetchAll(sources) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < sources.length) out.push(await fetchFeed(sources[next++]));
  }));
  return out;
}

async function main() {
  const dry = process.argv.includes("--dry-run");
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",").map(Number) : null;
  const started = Date.now();
  const now = new Date();
  if (process.argv.includes("--editions-only")) { await buildAndWriteEditions(dry); return; }
  if (process.argv.includes("--skip-if-recent")) {
    const minutes = Number(process.argv[process.argv.indexOf("--skip-if-recent") + 1]);
    const last = query("SELECT MAX(run_at) AS last FROM source_health")[0]?.last;
    if (shouldSkip(last, now, minutes)) { console.log(`Skipped: last collection ${last} is under ${minutes} min old.`); return; }
  }
  const retryCutoff = new Date(now - RETRY_DAYS * 864e5).toISOString();
  // Collectable sources, plus switched-off ones due for their weekly retry.
  let sources = query(SELECT_COLLECTABLE.replace("AND health_disabled_at IS NULL", `AND (health_disabled_at IS NULL OR health_disabled_at < '${retryCutoff}')`)
    .replace("SELECT id,", "SELECT health_disabled_at, id,"));
  if (only) sources = sources.filter((s) => only.includes(s.id));
  const history = new Map();
  for (const r of query(`SELECT source_id, http, items, described, error, retry_after FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY source_id ORDER BY run_at DESC) AS rn
    FROM source_health WHERE run_at >= '${new Date(now - 3 * 864e5).toISOString()}') WHERE rn <= ${BAD_RUNS}`)) {
    if (!history.has(r.source_id)) history.set(r.source_id, []);
    history.get(r.source_id).push(r);
  }
  const waiting = new Set([...history].filter(([, rows]) => rows[0].retry_after && rows[0].retry_after > now.toISOString()).map(([id]) => id));
  sources = sources.filter((s) => !waiting.has(s.id));
  const wasDisabled = new Set(sources.filter((s) => s.health_disabled_at).map((s) => s.id));
  const since = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  const stories = query(`SELECT id, title, short_text, medium_text, image_url, image_credit, city_id, level, published_at, rank
    FROM stories WHERE published_at >= '${new Date(Date.now() - 48 * 3.6e6).toISOString()}'`);
  const urls = new Set(query(`SELECT ss.url FROM story_sources ss JOIN stories s ON s.id = ss.story_id WHERE s.first_seen >= '${since}'`).map((r) => r.url));
  const fetched = await fetchAll(sources);
  const run = processRun(fetched, { stories, urls }, loadCities(), now);
  const decision = decideHealth(run.health, history, wasDisabled, new Map(sources.map((s) => [s.id, s.role])));
  const sql = [run.sql, healthSql(decision, now)].filter(Boolean).join("\n");
  const { stats, health } = run;
  const name = (id) => sources.find((s) => s.id === id)?.publisher ?? id;
  const failed = health.filter((h) => h.error).map((h) => `${name(h.source_id)}: ${h.error}`);
  console.log(`Feeds ${stats.ok}/${stats.feeds} OK · ${stats.candidates} usable items · ${stats.newStories} new stories · ${stats.merged} existing stories updated${waiting.size ? ` · ${waiting.size} waiting (429)` : ""}`);
  if (failed.length) console.log(`Failed (${failed.length}):\n  ${failed.join("\n  ")}`);
  if (decision.disable.length) console.log(`Switched off: ${decision.disable.map(name).join(", ")}`);
  if (decision.enable.length) console.log(`Switched back on: ${decision.enable.map(name).join(", ")}`);
  if (dry) { console.log("Dry run: nothing written."); return; }
  const how = writeSql(sql);
  console.log(`Written to D1 (${how}) in ${Math.round((Date.now() - started) / 1000)} s.`);
  await buildAndWriteEditions(false);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
