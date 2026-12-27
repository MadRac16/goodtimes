// Hourly collector entry point. Locally uses the wrangler login; in GitHub Actions (T6) uses
// CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID secrets, which wrangler reads automatically.
// Run: npm run collect   (add -- --dry-run to fetch and process without writing)
import { writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SELECT_COLLECTABLE } from "../scripts/load-sources.mjs";
import { processRun, KEEP_DAYS } from "./process.mjs";
import { loadCities } from "./cities.mjs";

export const USER_AGENT = "GoodTimesBot/1.0 (+https://goodtimes-9sm.pages.dev/about)";
const ROOT = new URL("../", import.meta.url);
const WRANGLER = fileURLToPath(new URL("node_modules/wrangler/bin/wrangler.js", ROOT));
const CONCURRENCY = 6;
const TIMEOUT_MS = 15000;

function d1(args) {
  return execFileSync(process.execPath, [WRANGLER, "d1", "execute", "goodtimes", "--remote", "--yes", "--config", "worker/wrangler.toml", ...args, "--json"],
    { cwd: fileURLToPath(ROOT), encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}
const query = (sql) => JSON.parse(d1(["--command", sql.replace(/\s+/g, " ")]))[0].results;

async function fetchFeed(source) {
  const fetchedAt = new Date();
  try {
    const res = await fetch(source.feed_url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) { res.body?.cancel(); return { source, fetchedAt, http: res.status, error: `HTTP ${res.status}` }; }
    return { source, fetchedAt, http: res.status, xml: await res.text() };
  } catch (e) {
    return { source, fetchedAt, http: null, error: (e.name === "TimeoutError" ? "Timed out" : e.message).slice(0, 200) };
  }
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
  const started = Date.now();
  const sources = query(SELECT_COLLECTABLE);
  const since = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  const stories = query(`SELECT id, title, short_text, medium_text, image_url, image_credit, city_id, level, published_at, rank
    FROM stories WHERE published_at >= '${new Date(Date.now() - 48 * 3.6e6).toISOString()}'`);
  const urls = new Set(query(`SELECT ss.url FROM story_sources ss JOIN stories s ON s.id = ss.story_id WHERE s.first_seen >= '${since}'`).map((r) => r.url));
  const fetched = await fetchAll(sources);
  const { sql, stats, health } = processRun(fetched, { stories, urls }, loadCities());
  const failed = health.filter((h) => h.error).map((h) => `${sources.find((s) => s.id === h.source_id).publisher}: ${h.error}`);
  console.log(`Feeds ${stats.ok}/${stats.feeds} OK · ${stats.candidates} usable items · ${stats.newStories} new stories · ${stats.merged} existing stories updated`);
  if (failed.length) console.log(`Failed (${failed.length}):\n  ${failed.join("\n  ")}`);
  if (dry) { console.log("Dry run: nothing written."); return; }
  mkdirSync(new URL(".cache/", ROOT), { recursive: true });
  const file = fileURLToPath(new URL(".cache/collect.sql", ROOT));
  writeFileSync(file, sql);
  d1(["--file", file]);
  console.log(`Written to D1 in ${Math.round((Date.now() - started) / 1000)} s.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
