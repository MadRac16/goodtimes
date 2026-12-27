// GET /status — source health (SPEC §4, T6). Cloudflare Pages Function with the D1 binding "DB".
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const ist = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST" : "—");

export async function loadStatus(db) {
  const { results: rows } = await db.prepare(`
    SELECT s.id, s.publisher, s.coverage, s.role, s.health_disabled_at, h.run_at, h.http, h.items, h.described, h.newest_hours, h.error
    FROM sources s
    LEFT JOIN source_health h ON h.source_id = s.id AND h.run_at = (SELECT MAX(run_at) FROM source_health WHERE source_id = s.id)
    WHERE s.status IN ('active','retry') AND s.feed_url IS NOT NULL
    ORDER BY s.health_disabled_at IS NULL, s.publisher`).all();
  const lastRun = rows.reduce((m, r) => (r.run_at && r.run_at > m ? r.run_at : m), "");
  return { rows, lastRun };
}

export function renderStatus({ rows, lastRun }) {
  const bad = (r) => Boolean(r.error) || (r.role === "rank_only" ? !r.items : !r.described);
  const off = rows.filter((r) => r.health_disabled_at);
  const ok = rows.filter((r) => !r.health_disabled_at && r.run_at && !bad(r)).length;
  const state = (r) => r.health_disabled_at ? `<b class="off">Switched off</b>`
    : !r.run_at ? "Not run yet" : bad(r) ? `<span class="warn">Problem</span>` : r.role === "rank_only" ? "OK (ranking only)" : "OK";
  const tr = (r) => `<tr><td>${esc(r.publisher)}</td><td>${esc(r.coverage)}</td><td>${state(r)}</td><td>${esc(r.http ?? "—")}</td><td>${r.described ?? 0}/${r.items ?? 0}</td><td>${r.newest_hours == null ? "—" : esc(r.newest_hours) + " h"}</td><td>${esc(r.error || "")}</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sources &amp; status — The GoodTimes</title><link rel="stylesheet" href="/css/theme.css">
<style>table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid var(--rule);padding:6px 8px;text-align:left;vertical-align:top}
th{font:500 12px var(--f-label);letter-spacing:.08em;text-transform:uppercase;color:var(--mu)}.off{color:var(--ac)}.warn{color:#e0b46c}h1{font-family:var(--f-head)}.scroll{overflow-x:auto}a{color:var(--mu)}</style></head>
<body><div class="wrap"><p><a href="/">← The GoodTimes</a></p><h1>Sources &amp; status</h1>
<p>Last collection: <b>${esc(ist(lastRun))}</b> · ${ok} of ${rows.length} feeds OK · ${off.length} switched off.</p>
<p style="color:var(--mu)">A feed is switched off after 6 runs in a row with no usable stories or an error, or 3 runs in a row where it refuses us. Switched-off feeds are retried once a week.</p>
<h2 class="lbl">Switched off (${off.length})</h2>${off.length ? `<ul>${off.map((r) => `<li>${esc(r.publisher)} — ${esc(r.coverage)} (since ${esc(ist(r.health_disabled_at))})</li>`).join("")}</ul>` : "<p>None.</p>"}
<h2 class="lbl">All feeds</h2><div class="scroll"><table><thead><tr><th>Publisher</th><th>Coverage</th><th>State</th><th>HTTP</th><th>Usable/items</th><th>Newest</th><th>Error</th></tr></thead>
<tbody>${rows.map(tr).join("")}</tbody></table></div></div></body></html>`;
}

export async function onRequestGet({ env }) {
  try {
    return new Response(renderStatus(await loadStatus(env.DB)), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
    });
  } catch {
    return new Response("Status is not available right now. Please try again in a few minutes.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
