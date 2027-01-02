// The GoodTimes page (T8): reader choices, welcome step, edition loading, Reset. Choices stay on this device only.
import { attachCombobox } from "./search.js";
import { renderEdition, skeleton, TOPICS, istTime } from "./render.js";

const PREFS = "gt", LAST = "gt-last";
const $ = (id) => document.getElementById(id);
const defaults = () => ({ city: null, topics: [...TOPICS], len: "medium", ready: false });
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let prefs = { ...defaults(), ...read(PREFS) };
const save = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* private mode */ } };
const placeText = (p) => (p ? (p.label?.startsWith("Area of") ? p.name : `${p.name}, ${p.state}`) : "");

function drawControls() {
  const all = prefs.topics.length === TOPICS.length;
  $("chips").innerHTML = TOPICS.map((t) => `<button type="button" class="chip" aria-pressed="${prefs.topics.includes(t)}" data-t="${t}">${t}</button>`).join("") +
    `<button type="button" class="chip sa" id="sa">${all ? "Clear all" : "Select all"}</button>`;
  $("seg").innerHTML = ["short", "medium", "detailed"].map((l) => `<button type="button" aria-pressed="${prefs.len === l}" data-l="${l}">${l[0].toUpperCase() + l.slice(1)}</button>`).join("");
}

function welcome() {
  $("edition").innerHTML = `<section class="welcome"><h2 class="sec">Welcome</h2>
<p>Set up your paper in three steps, then press <b>Show my paper</b>. Your choices stay on this device.</p>
<ol><li>Type your <b>city or area</b> in the box above.</li><li>Pick your <b>topics</b>.</li><li>Choose a <b>length</b>: Short, Medium or Detailed.</li></ol>
<button type="button" id="go" class="go" ${prefs.city ? "" : "disabled"}>Show my paper</button>
${prefs.city ? "" : `<p class="hint">Choose your city first.</p>`}</section>`;
}

let current = null, seq = 0;
async function load() {
  if (!prefs.ready || !prefs.city) { welcome(); return; }
  const p = prefs.city;
  const key = `city=${encodeURIComponent(p.id)}&edition=${encodeURIComponent(p.edition?.id ?? p.id)}`;
  const my = ++seq;
  $("edition").setAttribute("aria-busy", "true");
  $("edition").innerHTML = skeleton();
  let data = null, stale = false;
  try {
    const res = await fetch(`/api/edition?${key}`);
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
    try { localStorage.setItem(LAST, JSON.stringify({ key, data })); } catch { /* storage full: skip offline copy */ }
  } catch {
    const last = read(LAST);
    if (last?.key === key) { data = last.data; stale = true; }
  }
  if (my !== seq) return;
  $("edition").removeAttribute("aria-busy");
  current = data ? { data, stale } : null;
  draw();
}

function draw() {
  if (!prefs.ready || !prefs.city) { welcome(); return; }
  if (!current) {
    $("edition").innerHTML = `<p class="banner">We can't load the news right now. Please check your connection and try again in a few minutes.</p>`;
    $("upd").textContent = "";
    return;
  }
  const { data, stale } = current;
  $("edition").innerHTML = (stale ? `<p class="banner">Showing the edition from ${istTime(data.builtAt)} IST.</p>` : "") + renderEdition(data, prefs, prefs.city);
  $("upd").textContent = `Edition updated ${istTime(data.builtAt)} IST`;
  for (const img of $("edition").querySelectorAll(".ph img")) img.addEventListener("error", () => img.closest(".ph").remove(), { once: true });
}

$("chips").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.id === "sa") prefs.topics = prefs.topics.length === TOPICS.length ? [] : [...TOPICS];
  else prefs.topics = prefs.topics.includes(b.dataset.t) ? prefs.topics.filter((t) => t !== b.dataset.t) : [...prefs.topics, b.dataset.t];
  save(); drawControls(); draw();
});
$("seg").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  prefs.len = b.dataset.l;
  save(); drawControls(); draw();
});
$("edition").addEventListener("click", (e) => {
  if (e.target.id !== "go" || !prefs.city) return;
  prefs.ready = true;
  save(); load();
});
$("reset").addEventListener("click", () => {
  try { localStorage.removeItem(PREFS); localStorage.removeItem(LAST); } catch { /* ignore */ }
  prefs = defaults(); current = null;
  $("q").value = ""; $("upd").textContent = "";
  drawControls(); welcome(); $("q").focus();
});
attachCombobox({ input: $("q"), list: $("dd"), box: $("sb"), onPick: (place) => {
  prefs.city = place;
  save();
  if (prefs.ready) load(); else welcome();
} });

$("dt").textContent = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" });
$("q").value = placeText(prefs.city);
drawControls();
load();
