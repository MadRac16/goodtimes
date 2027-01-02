// Edition rendering (T8): pure functions that turn /api/edition data + reader choices into HTML. Used by app.js and tests.
import { visibleStories, layoutSection, storyText, TARGET, SUBJECTS } from "./edition.js";

export const TOPICS = ["City", "India", "World", "Business", "Technology", "Sports", "Entertainment", "Science", "Health"];
export const SECTIONS = [["city", "City"], ["india", "India"], ["world", "World"]];

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? esc(u) : null);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function timeAgo(iso, now = new Date()) {
  const m = Math.max(0, Math.round((now - new Date(iso)) / 6e4));
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
export const istTime = (iso) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });

function body(story, len) {
  const t = storyText(story, len);
  if (t.detailed) {
    const d = t.detailed;
    return `<ul class="kp">${(d.keyPoints || []).map((k) => `<li>${esc(k)}</li>`).join("")}</ul>` +
      [["What happened", d.whatHappened], ["Background", d.background], ["What's next", d.whatsNext]]
        .filter(([, v]) => v).map(([h, v]) => `<p class="sub">${h}</p><p>${esc(v)}</p>`).join("");
  }
  let html = `<p>${esc(t.text)}</p>`;
  if (t.also) html += `<p class="also">${esc(t.also)}</p>`;
  if (t.readMore) {
    const u = safeUrl(t.readMore.url);
    html += `<p class="more">${u ? `<a href="${u}" target="_blank" rel="noopener noreferrer">Read more at ${esc(t.readMore.publisher)}</a>` : ""}</p>`;
  }
  return html;
}

export function card(story, len, lead, now, section = "") {
  const url = safeUrl(story.url);
  const img = safeUrl(story.image);
  const title = url ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${esc(story.title)}</a>` : esc(story.title);
  const photo = img ? `<a class="ph" href="${url || img}" target="_blank" rel="noopener noreferrer" tabindex="-1"><img src="${img}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>` : "";
  const label = story.topic === "general" ? section : cap(story.topic);
  const fill = story.fill ? `From ${esc(story.fill)}` : "";
  const top = [label, fill].filter(Boolean).join(" · ");
  const text = `<div>${top ? `<span class="tl">${esc(top)}</span>` : ""}<h3>${title}</h3>${body(story, len)}
<p class="meta">Sources: ${story.sources.map(esc).join(", ")} · ${timeAgo(story.at, now)}${img && story.imageCredit ? ` · Photo: ${esc(story.imageCredit)}` : ""}</p></div>`;
  return `<article class="card${lead ? " lead" : ""}" data-len="${len}">${lead ? photo + text : text.replace("<div>", `<div>${photo}`)}</article>`;
}

// prefs: { topics: string[], len: "short"|"medium"|"detailed" }; place: the reader's chosen place (from search).
export function renderEdition(data, prefs, place, now = new Date()) {
  const on = new Set(prefs.topics);
  const subjects = new Set(SUBJECTS.filter((s) => on.has(cap(s))));
  let html = "";
  const near = data.city.nearest;
  if (near) html += `<p class="banner">Nearest local edition: ${esc(near.name)} (≈ ${esc(place?.lat != null && near.lat != null ? Math.round(kmBetween(place, near)) : near.km)} km)</p>`;
  else if (place && place.distanceKm != null && place.edition?.id !== place.id) html += `<p class="banner">Nearest local edition: ${esc(data.city.name)} (≈ ${esc(place.distanceKm)} km)</p>`;
  for (const [key, name] of SECTIONS) {
    if (!on.has(name)) continue;
    const heading = key === "city" ? `City · ${esc(near ? near.name : data.city.name)}` : name;
    const list = visibleStories(data.sections[key] || [], subjects);
    html += `<section class="sec" aria-label="${name}"><h2 class="sec">${heading}</h2>`;
    html += list.length
      ? `<div class="grid">${layoutSection(list, prefs.len, TARGET[key]).map(({ story, len }, i) => card(story, len, i === 0, now, name)).join("")}</div>`
      : `<p class="empty">No new ${name} stories this hour.</p>`;
    html += "</section>";
  }
  return html || `<p class="empty">Choose at least one topic above.</p>`;
}

function kmBetween(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export const skeleton = () => `<div class="grid">${'<div class="card sk" aria-hidden="true"><div class="ph"></div><p></p><p></p></div>'.repeat(6)}</div>`;
