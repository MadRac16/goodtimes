# The GoodTimes — SPEC v3.1
*Trusted news, tailored to your interests.*

## 1. Product
A free, public, English-only personalised newspaper for India. The reader types a city, picks topics and a story length, and gets a fresh edition (city + India + world) rebuilt every hour. There is no sign-up. Choices are remembered on the reader's own device only.

## 2. Change log
| Version | Change |
|---|---|
| v2 | India-only place search; neighbouring countries in World; single master `sources.csv`; headline-only stories excluded. |
| **v3** | Applied the 27 Dec 2026 audit. Cleaned `sources.csv` (105 rows). Descriptions are now filtered **per story**, not per feed. Added source health tracking with automatic disabling. Coverage tiers per city with nearest-city fallback. Honest collector identity. Detailed length now scales with the available facts and is never padded. Future-dated items are clamped. |
| **v3.1** | **Only Detailed uses AI.** Short = first sentence of the publisher summary; Medium = full publisher summary + "Also reported by". AI budget spent on Detailed only. |

## 3. Must-have (v1 launch)
1. **City search**: India places from GeoNames, spelling tolerant (Navasari→Navsari, Bombay→Mumbai, dad→Dadar). The dropdown is attached to the search field, light theme, with no "type 2 letters" helper. Areas (Dadar, Borivali, Adajan) use their parent city's edition. Duplicate names show the state (Aurangabad, Maharashtra / Bihar). Places not in the built-in list show "Not found — try the nearest town" (no outside place-search service: Photon blocks all *.pages.dev sites, owner decision 27 Dec 2026). Must pass the 50-search test (§9).
2. **Topics**: City, India, World, Business, Technology, Sports, Entertainment, Science, Health. Select all is a **separate** button.
3. **Lengths**: Short, Medium, Detailed (see §5).
4. **Edition**: City section, then India, then World, each filtered by topic. Every story has a headline, description, source name, time and a link to the publisher. A photo appears only when the feed provides one.
5. **Weather** for the chosen city (Open-Meteo, no key). **Thought of the day** from a bundled list of 366 public-domain quotes, rotated by date (no API).
6. **Memory**: city, topics and length saved in `localStorage`. A clear **Reset** button clears them.
7. **Print**: light print stylesheet, one column, no controls.
8. **Busy hours**: never drop stories to save space. If a section has more than its target count, step the length down one level for the lower-ranked stories (Detailed→Medium→Short).

## 4. Sources and collection rules
- **Master list:** `sources.csv`. Columns: country, level, coverage, publisher, feed_url, role, status, ai_rewrite, photo, notes.
  - `role`: `primary` = may publish stories; `rank_only` = used only to boost ranking (no descriptions).
  - `status`: `active` / `retry` / `todo` / `disabled`. The collector reads only `active` and `retry` rows.
- **Collector identity:** User-Agent `GoodTimesBot/1.0 (+https://<site>/about)`. If a source returns 401/403/429, back off and mark it disabled after 3 runs. **No** browser impersonation, headless browsers, proxy rotation or article-page scraping. Read only the feed's title, description, image, link and date.
- **Per-story filter:** keep a story only if its plain-text description is at least 8 words and differs from its title. Strip HTML from descriptions, but read any text inside them first (TOI puts images inside the description).
- **Dates:** if a story's date is in the future, use the fetch time. Drop stories older than 48 h (72 h for thin cities).
- **De-duplication:** merge stories with ≥0.6 title-token similarity within 24 h. Keep the best description and photo, and list all sources.
- **Source health:** per run, store HTTP status, item count, described count and newest age. Auto-disable after 6 consecutive empty or failed runs, and list disabled sources on `/status`.
- **Photos:** hotlink the feed's image URL (don't copy it), credited "Photo: <publisher>", and linked to the article. If there is no image, show no image (no stock photos).
- **City matching:** a story belongs to a city if it came from that city's feed, **or** from a regional/national feed and the city name (or an alias) appears in the title or the first 30 words of the description.

## 5. Lengths and AI
| Length | Content | AI? |
|---|---|---|
| Short | First sentence of the publisher's description (~15–20 words; if the first sentence is under 8 words, add the next one) | No |
| Medium | The publisher's full description (best one among the merged sources) + "Also reported by: X, Y" | No |
| Detailed | Layered: **Key points** (3 bullets) → **What happened** → **Background** → **What's next**. Target 250–400 words. | Yes, if allowed |

Rules:
- **Only Detailed uses AI.** Short and Medium are built from feed text alone, so the site works fully with no AI.
- AI runs **only in the hourly collector**, never on page load. Cloudflare Workers AI first, Groq as backup. **Never** auto-switch to a paid plan; stop AI when the daily budget is used up.
- AI may only use facts from the collected descriptions; the prompt forbids adding facts. Detailed needs at least 2 primary sources. **Length follows the facts:** if the merged descriptions hold fewer than ~120 words of distinct facts, Detailed shows Medium. Never pad.
- Prioritise the AI budget: City stories first, then India, then World, highest-ranked first.
- If any source for a story has `ai_rewrite=no` (or `check`, which counts as no until its terms are checked), or AI is unavailable/budget used, Detailed shows Medium plus "Read more at <publisher>".
- Don't label AI text, but always show the sources.

## 6. Coverage tiers (audit 27 Dec 2026)
- **Strong (20):** Mumbai, Delhi, Kolkata, Bengaluru, Chennai, Hyderabad, Pune, Lucknow, Chandigarh, Noida, Gurugram, Thane, Kochi, Thiruvananthapuram, Vijayawada, Visakhapatnam, Puducherry, Madurai, Coimbatore, Tiruchirappalli.
- **Thin (18):** Jaipur, Bhopal, Patna, Ranchi, Dehradun, Surat, Vadodara, Rajkot, Mysuru, Nagpur, Guwahati, Panaji, Kanpur, Prayagraj, Bhubaneswar, Ludhiana, Mangaluru, Varanasi. These use their own stories first, then fill from the state and regional feeds.
- **Missing (18):** Ahmedabad, Indore, Ghaziabad, Agra, Nashik, Faridabad, Meerut, Srinagar, Aurangabad, Dhanbad, Amritsar, Jabalpur, Gwalior, Jodhpur, Raipur, Kota, Shimla, Jammu. These, and any other place, use the **nearest strong or thin city**, labelled "Nearest local edition: Pune (≈ 120 km)". Matching stories from regional and national feeds are still added.
- The edition is computed from the live data each hour, not from this list (a city's tier changes when its sources change).

## 7. Out of scope (v1)
Accounts, comments, other languages, places outside India, push notifications, paid APIs, Day in Brief, archive.

## 8. Architecture (verify free-tier limits in T0)
- **Front end:** Cloudflare Pages (static HTML/CSS/JS, self-hosted fonts).
- **Collector:** Cloudflare Worker on an hourly Cron Trigger. It processes sources in batches across several invocations so it stays within free CPU limits. **Fallback if T0 shows the limits are too tight:** run the collector in GitHub Actions (hourly schedule, public repo) and write results to D1 through the Cloudflare API.
- **Collector (T5):** `npm run collect` (`collector/`). Max 6 feeds at a time, 15 s timeout. Topics: publisher category tags → link section → keywords → "general". City matching covers the 56 §6 cities using place-index names and other names. Stories are kept 4 days and health rows 14 days.
- **Editions (T7):** built by the collector after every run (`collector/editions.mjs`), one per §6 city (56) plus shared `_india` and `_world`. Tier from live data: 8+ own stories in 48 h = strong; 1–7 in 72 h = thin, filled from regional feeds covering its state (or South/Northeast India); 0 = uses the nearest strong/thin city with "Nearest local edition: X (≈ N km)". Ranking: more outlets first, then newer. Section targets City 12 / India 15 / World 10 at the chosen length, then up to 40 in total one length shorter (owner decision A); general stories always shown, unticked subjects hidden. One-sentence descriptions: Short = Medium (owner decision A).
- **Storage:** D1 holds `sources`, `source_health`, `stories`, `story_sources` and `editions` (pre-built per city each hour by the collector). No KV: the free 1,000 writes/day is too tight (T0, LIMITS.md).
- **API:** `GET /api/edition?city=<placeId>&edition=<editionId>` (Pages Function) returns the place's own edition if it has one, else its parent/nearest edition, joined with `_india` and `_world`; edge-cached until the next hourly build. Also `/status`.
- **T0 decision:** the collector runs in GitHub Actions (the fallback above), because Workers Free allows only 10 ms of CPU per run. See LIMITS.md.
- **Place index:** a build script (`npm run build:places`) converts the GeoNames India dump into a compact, prefix-sharded JSON served from Pages (`web/places/`, ~3.1 MB, ~44,000 places). It includes names, alternate names, a sound key, state, population, lat/lon and parent city. Included: every place with a population figure, plus every place within 20 km of a city of 300,000+ or an edition city. **Parent city (T2 decision):** a place within 20 km of a strong/thin city is an area of the nearest one, with bigger cities reaching further (distance ÷ population^0.25), so Borivali→Mumbai and Kalyan→Thane. Hand-picked fixes live in `data/place_extras.csv`. Credit "Place data: GeoNames, CC-BY 4.0" on the About page.
- **Weather:** Open-Meteo, called from the browser and cached for 30 min.

## 9. Acceptance tests
1. **Search (50):** Mumbai, Bombay, Dadar, Borivali, Andheri, Navsari, Navasari, Surat, Adajan, Vadodara, Baroda, Ahmedabad, Kolkata, Calcutta, Chennai, Madras, Bengaluru, Bangalore, Bengluru, Hyderabad, Secunderabad, Pune, Poona, Kochi, Cochin, Thiruvananthapuram, Trivandrum, Gurugram, Gurgaon, Noida, Delhi, New Delhi, Aurangabad (2 results with states), Prayagraj, Allahabad, Varanasi, Banaras, Mysuru, Mysore, Mangaluru, Mangalore, Panaji, Panjim, Vizag, Puducherry, Pondicherry, Thane, Kalyan, Indore, Leh. Each must appear in the top 3 with the correct parent edition.
2. **Edition:** for each strong city, at least 8 city stories, all with descriptions. No headline-only story ever renders.
3. **Fallback:** Indore shows the nearest-edition label with a distance.
4. **Busy hour:** a 40-story section renders all 40 stories, with step-down lengths.
5. **AI guard:** with the AI budget set to 0, the site still renders; Short and Medium unchanged, Detailed falls back to Medium.
10. **Length difference:** for 10 sampled stories, Short is a single sentence and shorter than Medium.
6. **Health:** a source that is forced to fail is disabled after 6 runs and appears on `/status`.
7. **Memory:** reload restores the choices; Reset clears them.
8. **Print preview:** a clean single column.
9. **Lighthouse (mobile):** Performance ≥ 85, Accessibility ≥ 95.

## 10. Assumptions applied (change any by asking)
India-only place search. World = global sources plus Pakistan, Bangladesh, Sri Lanka and Nepal. Masthead "The GoodTimes" with the tagline above. Feed images shown with credit (personal project). Topic list as in §3.2. No Day in Brief.
