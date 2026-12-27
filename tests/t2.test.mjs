// T2 checks: place index output. Run `npm run build:places` first, then `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { soundKey, shardOf, rankPlaces } from "../web/js/placekey.js";

const dir = new URL("../web/places/", import.meta.url);
const built = existsSync(new URL("meta.json", dir));
const skip = !built && "place index not built (npm run build:places)";
const meta = built ? JSON.parse(readFileSync(new URL("meta.json", dir), "utf8")) : null;
const shards = new Map();
const shard = (q) => {
  const s = shardOf(q);
  if (!shards.has(s)) {
    const f = new URL(`${s}.json`, dir);
    shards.set(s, existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : []);
  }
  return shards.get(s);
};
// Entry: [id, name, state, pop, lat, lon, parentId, aliases[], soundKey]
const editionName = (id) => meta.editions.find((e) => e.id === id)?.name;
function search(q) {
  const ids = new Set(meta.editions.map((e) => e.id));
  return rankPlaces(shard(q), q, ids, 3).map((e) => ({
    name: e[1], state: meta.states[e[2]], parent: e[6] ? editionName(e[6]) : null, isEdition: ids.has(e[0]),
  }));
}

test("sound key matches common misspellings", () => {
  assert.equal(soundKey("Navasari"), soundKey("Navsari"));
  assert.equal(soundKey("Bengluru"), soundKey("Bengaluru"));
  assert.equal(soundKey("Calcutta"), soundKey("Kolkata"));
  assert.notEqual(soundKey("Pune"), soundKey("Patna"));
});

test("place index is under 5 MB in total", { skip }, () => {
  const total = readdirSync(dir).reduce((s, f) => s + statSync(new URL(f, dir)).size, 0);
  assert.ok(total < 5 * 1024 * 1024, `total ${(total / 1048576).toFixed(2)} MB`);
});

test("all 38 strong and thin edition cities are in the index", { skip }, () => {
  assert.equal(meta.editions.length, 38);
  for (const e of meta.editions) assert.ok(search(e.name).some((r) => r.isEdition && r.name), e.name);
});

// [query, expected place name, state, parent edition (null = none within 20 km)]
const cases = [
  ["Mumbai", "Mumbai", "Maharashtra", null], ["Bombay", "Mumbai", "Maharashtra", null],
  ["Dadar", "Dadar", "Maharashtra", "Mumbai"], ["Borivali", "Borivali", "Maharashtra", "Mumbai"],
  ["Andheri", "Andheri", "Maharashtra", "Mumbai"], ["Navsari", "Navsari", "Gujarat", null],
  ["Navasari", "Navsari", "Gujarat", null], ["Surat", "Surat", "Gujarat", null],
  ["Adajan", "Adajan", "Gujarat", "Surat"], ["Vadodara", "Vadodara", "Gujarat", null],
  ["Baroda", "Vadodara", "Gujarat", null], ["Ahmedabad", "Ahmedabad", "Gujarat", null],
  ["Kolkata", "Kolkata", "West Bengal", null], ["Calcutta", "Kolkata", "West Bengal", null],
  ["Chennai", "Chennai", "Tamil Nadu", null], ["Madras", "Chennai", "Tamil Nadu", null],
  ["Bengaluru", "Bengaluru", "Karnataka", null], ["Bangalore", "Bengaluru", "Karnataka", null],
  ["Bengluru", "Bengaluru", "Karnataka", null], ["Hyderabad", "Hyderabad", "Telangana", null],
  ["Secunderabad", "Secunderabad", "Telangana", "Hyderabad"], ["Pune", "Pune", "Maharashtra", null],
  ["Poona", "Pune", "Maharashtra", null], ["Kochi", "Kochi", "Kerala", null], ["Cochin", "Kochi", "Kerala", null],
  ["Thiruvananthapuram", "Thiruvananthapuram", "Kerala", null], ["Trivandrum", "Thiruvananthapuram", "Kerala", null],
  ["Gurugram", "Gurugram", "Haryana", null], ["Gurgaon", "Gurugram", "Haryana", null],
  ["Noida", "Noida", "Uttar Pradesh", null], ["Delhi", "Delhi", "Delhi", null],
  ["New Delhi", "New Delhi", "Delhi", "Delhi"], ["Prayagraj", "Prayagraj", "Uttar Pradesh", null],
  ["Allahabad", "Prayagraj", "Uttar Pradesh", null], ["Varanasi", "Varanasi", "Uttar Pradesh", null],
  ["Banaras", "Varanasi", "Uttar Pradesh", null], ["Mysuru", "Mysuru", "Karnataka", null],
  ["Mysore", "Mysuru", "Karnataka", null], ["Mangaluru", "Mangaluru", "Karnataka", null],
  ["Mangalore", "Mangaluru", "Karnataka", null], ["Panaji", "Panaji", "Goa", null], ["Panjim", "Panaji", "Goa", null],
  ["Vizag", "Visakhapatnam", "Andhra Pradesh", null], ["Puducherry", "Puducherry", "Puducherry", null],
  ["Pondicherry", "Puducherry", "Puducherry", null], ["Thane", "Thane", "Maharashtra", null],
  ["Kalyan", "Kalyan", "Maharashtra", "Thane"], ["Indore", "Indore", "Madhya Pradesh", null],
  ["Leh", "Leh", "Ladakh", null],
  ["dad", "Dadar", "Maharashtra", "Mumbai"], // SPEC §3.1 example: still typing
  ["Mulund", "Mulund", "Maharashtra", "Mumbai"], ["Bhandup", "Bhandup", "Maharashtra", "Mumbai"], // owner: Mumbai, not Thane
];

for (const [q, name, state, parent] of cases) {
  test(`search "${q}" → ${name}, ${state}${parent ? ` (area of ${parent})` : ""}`, { skip }, () => {
    const hit = search(q).find((r) => r.name === name && r.state === state);
    assert.ok(hit, `top 3 for "${q}": ${JSON.stringify(search(q))}`);
    assert.equal(hit.parent, parent);
  });
}

test(`search "Aurangabad" → 2 results with states`, { skip }, () => {
  const states = search("Aurangabad").filter((r) => r.name === "Aurangabad").map((r) => r.state);
  assert.ok(states.includes("Maharashtra") && states.includes("Bihar"), JSON.stringify(states));
});
