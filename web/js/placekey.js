// Shared by the place-index build script (scripts/build-places.mjs) and the browser search (T3).

export function normalize(s) {
  return String(s)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Phonetic key tuned for Indian place names: Navasari/Navsari, Bengluru/Bengaluru, Calcutta/Kolkata.
export function soundKey(s) {
  let k = normalize(s).replace(/ /g, "");
  if (!k) return "";
  k = k
    .replace(/ph/g, "f").replace(/bh/g, "b").replace(/dh/g, "d").replace(/th/g, "t")
    .replace(/kh/g, "k").replace(/gh/g, "g").replace(/sh/g, "s").replace(/ch/g, "c")
    .replace(/ck/g, "k").replace(/c/g, "k").replace(/q/g, "k").replace(/x/g, "ks")
    .replace(/w/g, "v").replace(/z/g, "j");
  const head = k[0];
  const tail = k.slice(1).replace(/[aeiouyh]/g, "");
  return (head + tail).replace(/(.)\1+/g, "$1");
}

// Shard file name for a query or place name: first two letters/digits.
export function shardOf(s) {
  const k = normalize(s).replace(/ /g, "");
  return k.length >= 2 ? k.slice(0, 2) : null;
}

// Rank shard entries for a query. Entry: [id, name, state, pop, lat, lon, parentId, aliases[], soundKey].
// Order: exact name or other name > starts-with > sounds-like (short queries treat the first two alike, since the
// reader is still typing); then edition cities; areas of editions; hand-picked places (data/place_extras.csv);
// exact name over other name; population; shorter name. Entry index 9 = hand-picked flag.
export function rankPlaces(entries, query, editionIds, limit = 8) {
  const q = normalize(query).replace(/ /g, "");
  const sk = soundKey(query);
  const flat = (x) => normalize(x).replace(/ /g, "");
  const short = q.length < 4;
  const out = [];
  for (const e of entries) {
    const name = flat(e[1]);
    const aliases = e[7].map(flat);
    let level = 0;
    if (name === q || aliases.includes(q)) level = short ? 2 : 3;
    else if (name.startsWith(q) || aliases.some((a) => a.startsWith(q))) level = 2;
    else if (e[8] === sk || e[7].some((a) => soundKey(a) === sk)) level = 1;
    if (!level) continue;
    const local = e[6] ? 1 : 0;
    out.push({ e, level, edition: editionIds.has(e[0]) ? 1 : 0, local, featured: e[9] ? 1 : 0, exact: name === q || name.startsWith(q) ? 1 : 0 });
  }
  out.sort((a, b) => b.level - a.level || b.edition - a.edition || b.local - a.local || b.featured - a.featured ||
    b.exact - a.exact || b.e[3] - a.e[3] || a.e[1].length - b.e[1].length);
  return out.slice(0, limit).map((x) => x.e);
}
