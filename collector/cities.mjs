// The 56 SPEC §6 cities (38 editions + 18 "missing"), with GeoNames ids and other names from the place index.
import { readFileSync, existsSync } from "node:fs";
import { rankPlaces, shardOf, normalize } from "../web/js/placekey.js";
import { buildCityMatcher, THIN_CITIES, MISSING_CITIES } from "./rules.mjs";

export function loadCities(placesDir = new URL("../web/places/", import.meta.url)) {
  const read = (f) => JSON.parse(readFileSync(new URL(f, placesDir), "utf8"));
  const meta = read("meta.json");
  const ids = new Set(meta.editions.map((e) => e.id));
  const list = [];
  for (const name of [...meta.editions.map((e) => e.name), ...MISSING_CITIES]) {
    const file = new URL(`${shardOf(name)}.json`, placesDir);
    const entries = existsSync(file) ? read(`${shardOf(name)}.json`) : [];
    const e = rankPlaces(entries, name, ids, 5).find((x) => normalize(x[1]) === normalize(name) || x[7].some((a) => normalize(a) === normalize(name)));
    if (!e) throw new Error(`City not in place index: ${name}`);
    list.push({ id: String(e[0]), name, aliases: e[7], state: meta.states[e[2]], lat: e[4], lon: e[5] });
  }
  const byName = new Map(list.map((c) => [c.name, c]));
  const thin = new Set(THIN_CITIES.map((n) => byName.get(n).id));
  return { list, byName, thin, match: buildCityMatcher(list) };
}
