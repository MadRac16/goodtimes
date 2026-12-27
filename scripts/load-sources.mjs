// sources.csv → D1 loader (T4). Also exports the shared "which feeds to collect" rule for the collector (T5).
// Run: npm run load:sources            (live D1)
//      npm run load:sources -- --local (local D1 copy)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ALLOWED = {
  level: ["international", "national", "regional", "city"],
  role: ["primary", "rank_only"],
  status: ["active", "retry", "todo", "disabled"],
  ai_rewrite: ["yes", "no", "check"],
  photo: ["feed_image_with_credit", "none"],
};
const COLUMNS = ["country", "level", "coverage", "publisher", "feed_url", "role", "status", "ai_rewrite", "photo", "notes"];

// The collector reads only these rows (SPEC §4). Health auto-disable (T6) sets health_disabled_at.
export const SELECT_COLLECTABLE = `SELECT id, country, level, coverage, publisher, feed_url, role, status, ai_rewrite
FROM sources WHERE status IN ('active','retry') AND feed_url IS NOT NULL AND health_disabled_at IS NULL ORDER BY id`;

// ai_rewrite 'check' counts as 'no' until its terms are checked (owner decision, 27 Dec 2026).
export const aiAllowed = (source) => source.ai_rewrite === "yes";

export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

export function readSources(text) {
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (header.join(",") !== COLUMNS.join(",")) throw new Error(`sources.csv: header must be ${COLUMNS.join(",")}`);
  const errors = [];
  const seen = new Set();
  const sources = rows.map((cells, i) => {
    const line = i + 2;
    const s = Object.fromEntries(COLUMNS.map((c, j) => [c, (cells[j] ?? "").trim()]));
    for (const [col, values] of Object.entries(ALLOWED)) {
      if (!values.includes(s[col])) errors.push(`row ${line} (${s.publisher}): ${col} "${s[col]}" must be one of ${values.join(", ")}`);
    }
    if (!s.country || !s.publisher) errors.push(`row ${line}: country and publisher are required`);
    if (s.feed_url && !/^https?:\/\/[^\s]+$/.test(s.feed_url)) errors.push(`row ${line} (${s.publisher}): feed_url is not a web address`);
    if (!s.feed_url && s.status !== "todo") errors.push(`row ${line} (${s.publisher}): feed_url is required unless status is todo`);
    s.key = s.feed_url || `todo:${s.publisher}|${s.coverage}`;
    if (seen.has(s.key)) errors.push(`row ${line} (${s.publisher}): duplicate feed (${s.key})`);
    seen.add(s.key);
    return s;
  });
  if (errors.length) throw new Error(`sources.csv has ${errors.length} problem(s):\n- ${errors.join("\n- ")}`);
  return sources;
}

const lit = (v) => (v === "" || v == null ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);

export function buildSql(sources) {
  const cols = ["key", ...COLUMNS];
  const upserts = sources.map((s) =>
    `INSERT INTO sources (${cols.join(", ")}, in_csv) VALUES (${cols.map((c) => lit(s[c])).join(", ")}, 1)
ON CONFLICT(key) DO UPDATE SET ${COLUMNS.map((c) => `${c}=excluded.${c}`).join(", ")}, in_csv=1;`);
  return [
    "UPDATE sources SET in_csv = 0;",
    ...upserts,
    "UPDATE sources SET status = 'disabled', notes = 'Removed from sources.csv' WHERE in_csv = 0;",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL("../", import.meta.url);
  const target = process.argv.includes("--local") ? "--local" : "--remote";
  try {
    const sources = readSources(readFileSync(new URL("sources.csv", root), "utf8"));
    mkdirSync(new URL(".cache/", root), { recursive: true });
    const file = fileURLToPath(new URL(".cache/sources-load.sql", root));
    writeFileSync(file, buildSql(sources));
    const wranglerJs = fileURLToPath(new URL("node_modules/wrangler/bin/wrangler.js", root));
    const wrangler = [wranglerJs, "d1", "execute", "goodtimes", target, "--yes", "--config", "worker/wrangler.toml"];
    const run = (extra) => execFileSync(process.execPath, [...wrangler, ...extra, "--json"], { cwd: fileURLToPath(root), encoding: "utf8" });
    run(["--file", file]);
    const count = JSON.parse(run(["--command", "SELECT COUNT(*) AS n FROM sources"]))[0].results[0].n;
    const picked = JSON.parse(run(["--command", `SELECT COUNT(*) AS n FROM (${SELECT_COLLECTABLE})`]))[0].results[0].n;
    console.log(`Loaded ${sources.length} rows from sources.csv (${target.slice(2)}). Database: ${count} sources, ${picked} will be collected.`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
