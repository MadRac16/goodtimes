// City search: local place index (T2) + Photon on click only. Used by index.html, the test page and Node tests.
import { normalize, shardOf, rankPlaces } from "./placekey.js";

const PHOTON = "https://photon.komoot.io/api/";
const INDIA_BBOX = "68,6,98,37.5";

export function km(aLat, aLon, bLat, bLon) {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export function createPlaceSearch(load = (file) => fetch(`/places/${file}`).then((r) => (r.ok ? r.json() : []))) {
  const cache = new Map();
  const get = (file) => {
    if (!cache.has(file)) cache.set(file, load(file).catch(() => { cache.delete(file); return []; }));
    return cache.get(file);
  };
  const metaP = get("meta.json");

  // Every result says which edition it gets: its own, its parent city's, or the nearest one with a distance.
  function describe(meta, p) {
    const editions = meta.editions;
    const own = editions.find((e) => e.id === p.id);
    const parent = p.parentId && editions.find((e) => e.id === p.parentId);
    let edition = own || parent, distanceKm = null;
    if (!edition) {
      edition = editions.reduce((best, e) => (km(p.lat, p.lon, e.lat, e.lon) < km(p.lat, p.lon, best.lat, best.lon) ? e : best));
      distanceKm = Math.round(km(p.lat, p.lon, edition.lat, edition.lon));
    }
    return { ...p, label: parent ? `Area of ${parent.name}` : p.state, edition: { id: edition.id, name: edition.name }, distanceKm };
  }

  async function search(query, limit = 8) {
    const meta = await metaP;
    if (!meta?.editions) return [];
    const q = normalize(query).replace(/ /g, "");
    if (!q) return [];
    if (q.length === 1) {
      return meta.editions.filter((e) => normalize(e.name).startsWith(q)).slice(0, limit)
        .map((e) => describe(meta, { id: e.id, name: e.name, state: e.state, lat: e.lat, lon: e.lon, parentId: 0 }));
    }
    const ids = new Set(meta.editions.map((e) => e.id));
    const entries = await get(`${shardOf(query)}.json`);
    return rankPlaces(entries, query, ids, limit).map((e) =>
      describe(meta, { id: e[0], name: e[1], state: meta.states[e[2]] || "", lat: e[4], lon: e[5], parentId: e[6] }));
  }

  async function searchAll(query, limit = 8) {
    const meta = await metaP;
    const url = `${PHOTON}?q=${encodeURIComponent(query)}&lang=en&limit=15&bbox=${INDIA_BBOX}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
    const seen = new Set();
    return (await res.json()).features
      .filter((f) => f.properties.countrycode === "IN" && f.properties.name)
      .map((f) => ({ id: `osm:${f.properties.osm_type}${f.properties.osm_id}`, name: f.properties.name, state: f.properties.state || "",
        lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], parentId: 0 }))
      .filter((p) => { const k = `${p.name}|${p.state}`; return !seen.has(k) && seen.add(k); })
      .slice(0, limit)
      .map((p) => describe(meta, p));
  }

  return { search, searchAll };
}

// Attach the combobox behaviour (DESIGN.md §Layout 3) to an input + listbox.
export function attachCombobox({ input, list, box, onPick, places = createPlaceSearch() }) {
  let hits = [], active = -1, photon = false, seq = 0;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function open(show) {
    list.hidden = !show;
    box.classList.toggle("open", show);
    input.setAttribute("aria-expanded", String(show));
    if (!show) input.removeAttribute("aria-activedescendant");
  }
  function draw(note) {
    const rows = hits.map((p, i) => `<li role="option" id="dd-${i}" data-i="${i}" aria-selected="${i === active}" class="${i === active ? "on" : ""}"><b>${esc(p.name)}</b><small>${esc(p.label)}</small></li>`);
    if (note) rows.push(`<li class="note" role="presentation">${esc(note)}</li>`);
    if (photon) rows.push(`<li class="credit" role="presentation">© OpenStreetMap contributors · Photon</li>`);
    else rows.push(`<li role="option" id="dd-all" data-i="all" class="all${active === hits.length ? " on" : ""}" aria-selected="${active === hits.length}">Search all places…</li>`);
    list.innerHTML = rows.join("");
    if (active >= 0) input.setAttribute("aria-activedescendant", active === hits.length ? "dd-all" : `dd-${active}`);
    open(true);
  }
  async function update() {
    const my = ++seq;
    photon = false;
    if (!input.value.trim()) { hits = []; open(false); return; }
    const res = await places.search(input.value);
    if (my !== seq) return;
    hits = res; active = hits.length ? 0 : -1;
    draw(hits.length ? "" : "No match in our list. Try “Search all places”.");
  }
  async function runPhoton() {
    const my = ++seq;
    photon = true; hits = []; active = -1;
    draw("Searching all places…");
    try {
      const res = await places.searchAll(input.value);
      if (my !== seq) return;
      hits = res; active = hits.length ? 0 : -1;
      draw(hits.length ? "" : "No places found in India.");
    } catch {
      if (my === seq) { photon = false; draw("Search all places is not available right now. Try again in a moment."); }
    }
  }
  function pick(i) {
    if (i === "all" || i === hits.length) { runPhoton(); return; }
    const p = hits[i];
    if (!p) return;
    input.value = p.label.startsWith("Area of") ? p.name : `${p.name}, ${p.state}`;
    open(false);
    onPick?.(p);
  }

  input.addEventListener("input", update);
  input.addEventListener("keydown", (e) => {
    if (list.hidden) { if (e.key === "ArrowDown") update(); return; }
    const last = photon ? hits.length - 1 : hits.length;
    if (e.key === "ArrowDown") { active = Math.min(active + 1, last); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(active - 1, 0); draw(); e.preventDefault(); }
    else if (e.key === "Enter") { pick(active < 0 ? 0 : active); e.preventDefault(); }
    else if (e.key === "Escape") open(false);
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (!li) return;
    e.preventDefault();
    pick(li.dataset.i === "all" ? "all" : Number(li.dataset.i));
  });
  input.addEventListener("blur", () => setTimeout(() => open(false), 150));
  return { search: places.search };
}
