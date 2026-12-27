// Source health rules (SPEC §4, T6). Pure: decides which sources to switch off or back on after a run.
export const BAD_RUNS = 6;        // empty or failed runs in a row → switch off
export const REFUSED_RUNS = 3;    // 401/403/429 runs in a row → switch off
export const RETRY_DAYS = 7;      // switched-off sources are tried again once a week (owner decision A)

const refused = (h) => [401, 403, 429].includes(h.http);
// rank_only feeds carry headlines only (SPEC §4), so for them "empty" means no items at all.
export const isBad = (h, role = "primary") => Boolean(h.error) || (role === "rank_only" ? !h.items : !h.described);

/**
 * @param runHealth  this run's health rows [{source_id, http, items, described, error}]
 * @param history    Map source_id → earlier health rows, newest first
 * @param wasDisabled Set of source ids that were switched off before this run (weekly retry)
 * @param roles      Map source_id → 'primary' | 'rank_only'
 */
export function decideHealth(runHealth, history, wasDisabled = new Set(), roles = new Map()) {
  const disable = [], enable = [];
  for (const h of runHealth) {
    const bad = (r) => isBad(r, roles.get(h.source_id));
    if (wasDisabled.has(h.source_id)) {
      (bad(h) ? disable : enable).push(h.source_id);
      continue;
    }
    const recent = [h, ...(history.get(h.source_id) || [])];
    const streak = (test) => { let n = 0; for (const r of recent) { if (!test(r)) break; n++; } return n; };
    if (streak(refused) >= REFUSED_RUNS || streak(bad) >= BAD_RUNS) disable.push(h.source_id);
  }
  return { disable, enable };
}

export function healthSql({ disable, enable }, now) {
  const sql = [];
  if (disable.length) sql.push(`UPDATE sources SET health_disabled_at = '${now.toISOString()}' WHERE id IN (${disable.join(",")});`);
  if (enable.length) sql.push(`UPDATE sources SET health_disabled_at = NULL WHERE id IN (${enable.join(",")});`);
  return sql.join("\n");
}

// A 429 with Retry-After (seconds or a date) → skip the source until then.
export function retryAfter(header, now = new Date()) {
  if (!header) return null;
  const secs = Number(header);
  const at = Number.isFinite(secs) ? new Date(now.getTime() + secs * 1000) : new Date(header);
  return isNaN(at) || at <= now ? null : at.toISOString();
}
