// GET /api/edition?city=<placeId>&edition=<editionId> — ready-made edition (T7). Reads only; no AI, no building.
// The place's own edition is used if it has one (e.g. Indore), otherwise its parent/nearest edition city.
const ID = /^-?\d{1,12}$/;
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", ...extra },
});

function join(rows, id) {
  const mine = rows.filter((r) => r.city_id.startsWith(`${id}#`)).sort((a, b) => Number(a.city_id.split("#")[1]) - Number(b.city_id.split("#")[1]));
  return mine.length ? JSON.parse(mine.map((r) => r.json).join("")) : null;
}

export async function loadEdition(db, city, edition) {
  const ids = [...new Set([city, edition, "_india", "_world"].filter(Boolean))];
  const where = ids.map((_, i) => `(city_id >= ?${i * 2 + 1} AND city_id < ?${i * 2 + 2})`).join(" OR ");
  const { results } = await db.prepare(`SELECT city_id, built_at, json FROM editions WHERE ${where}`)
    .bind(...ids.flatMap((id) => [`${id}#`, `${id}$`])).all();
  const local = join(results, city) || (edition ? join(results, edition) : null);
  const india = join(results, "_india"), world = join(results, "_world");
  if (!local || !india || !world) return null;
  return { builtAt: local.builtAt, city: local.city, sections: { city: local.stories, india: india.stories, world: world.stories } };
}

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const city = url.searchParams.get("city"), edition = url.searchParams.get("edition");
  if (!ID.test(city || "") || (edition && !ID.test(edition))) return json({ error: "Please choose a city." }, 400);

  const cache = caches.default;
  const key = new Request(`${url.origin}/api/edition?city=${city}&edition=${edition || ""}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const data = await loadEdition(env.DB, city, edition);
    if (!data) return json({ error: "No edition for this place yet." }, 404);
    // Fresh until shortly after the next hourly build (collector runs at :17).
    const age = (Date.now() - new Date(data.builtAt)) / 1000;
    const maxAge = Math.max(60, Math.min(3600, Math.round(3900 - age)));
    const res = json(data, 200, { "cache-control": `public, max-age=${maxAge}` });
    waitUntil(cache.put(key, res.clone()));
    return res;
  } catch {
    return json({ error: "The edition is not available right now." }, 503);
  }
}
