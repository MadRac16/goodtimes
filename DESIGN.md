# The GoodTimes — DESIGN v3.1

## Look
- **Palette (from the approved screenshots):** background `#1f1c19`, surface `#24201c`, rule lines `#3a332c`, ink `#efe6d6`, muted ink `#b9ad99`, accent `#e07a6c`. The search dropdown is **light**: `#f6f1e4` background with `#1f1c19` text, and the hovered row is `#ecdcc0`.
- **Print:** white paper, black ink, accent shown as dark red `#8a2b1f`.
- **Fonts (from `style 2.css`, self-hosted WOFF2):** masthead UnifrakturMaguntia; headlines Playfair Display 700; body PT Serif 400/700; labels, chips and buttons Oswald 500 in uppercase with letter-spacing 0.08em.

## Layout (top to bottom)
1. **Top strip:** date · weather (icon, °C, condition, city) · Reset button (right).
2. **Masthead:** "The GoodTimes", centred, with the tagline in italics below and a double rule.
3. **Controls bar:**
   - City search, with the dropdown attached directly below the field (same width, no gap, light theme). Each row shows the place name in bold, then "Area of Mumbai" or the state in muted text. If nothing matches, one muted row: "Not found — try the nearest town." (No "Search all places" row; see SPEC §3.1.) Keyboard support: ↑/↓/Enter/Esc.
   - Topic chips (toggle) and a **separate** "Select all" button.
   - Length: segmented control Short | Medium | Detailed.
4. **Thought of the day:** one italic line plus the author, between rules.
5. **Edition:** sections City → India → World. The first story in each section is the lead (large headline and wide photo), and the rest are in a 3-column grid (2 on tablet, 1 on mobile).
   - **Story card:** topic label · headline (a link to the publisher, opening in a new tab) · photo if present · text for the chosen length (Medium adds "Also reported by: …") · "Sources: A, B · 2 h ago" · "Photo: A".
   - **Detailed:** Key points shown as a bulleted box, then the sub-sections in small Oswald headings.
6. **Footer:** About · Sources & status (`/status`) · "Edition updated hh:mm IST".

## States
- **First visit (owner decision, T8):** a Welcome step asks for city, topics and length first; "Show my paper" is enabled once a city is chosen. No news shows until then. Later visits open straight to the saved paper; changes apply immediately.
- **Loading:** 6 grey skeleton cards.
- **Fallback city:** a banner above City: "Nearest local edition: Pune (≈ 120 km)".
- **Empty topic in a section:** "No new <topic> stories this hour."
- **Errors:** if weather fails, hide the weather; if the API fails, show the last cached edition and "Showing the edition from hh:mm".

## Responsive
Breakpoints at 1024 and 640 px. Works down to 320 px. The controls bar wraps, and chips scroll horizontally on mobile.

## Accessibility
Visible focus rings in the accent colour, the combobox uses ARIA (`role=combobox`, `listbox`, `aria-activedescendant`), contrast ≥ 4.5:1, and the edition region is `aria-live=polite`.

## Data model (D1)
- `sources(id, key, country, level, coverage, publisher, feed_url, role, status, ai_rewrite, photo, notes, in_csv, health_disabled_at)`: loaded by `npm run load:sources`; `key` = feed_url (or `todo:<publisher>|<coverage>`); `health_disabled_at` is set by T6 and survives reloads.
- `source_health(source_id, run_at, http, items, described, newest_hours, error)`
- `stories(id, title, short_text, medium_text, detailed_json, image_url, image_credit, topic, level, city_id, published_at, first_seen, rank)`
- `story_sources(story_id, source_id, url, description)`
- `editions(city_id, built_at, json)`: rebuilt hourly by the collector. Each edition (56 cities + `_india` + `_world`) is stored as ~20 KB pieces keyed `<id>#0`, `<id>#1`, … (D1 100 KB statement limit); `/api/edition` joins them. Served through the edge cache until the next build (no KV; see LIMITS.md).

## Mockup
`mockup.html` is a visual and interaction reference only. It uses sample stories and a small sample place list, and makes no network calls apart from Google Fonts.
