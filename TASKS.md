# The GoodTimes — TASKS v3.1
*v3.1 change: Short/Medium built without AI (T7, T8); AI limited to Detailed (T10).*
Run one task per Builder session. Plan in **Ask** mode, then build in **Agent** mode. Don't start a task until the previous task's done-check passes.

| # | Task | Done-check |
|---|---|---|
| T0 | Verify the current free-tier limits for Workers (CPU per invocation, Cron), D1, KV, Pages, Workers AI and Groq, plus Open-Meteo and Photon usage policies. Write them in `LIMITS.md` and choose the collector host (Worker in batches, or the GitHub Actions fallback). | `LIMITS.md` with sources and a decision. |
| T1 | Create the repo scaffold: Pages front end, Worker (`wrangler.toml`), D1 schema from DESIGN.md, self-hosted fonts, and deploy a blank page. | The live URL shows the masthead with the correct fonts and colours. |
| T2 | Write a place-index build script (GeoNames IN, alternate names, sound key, parent city, state) and shard the output. | The script runs locally and the output is under 5 MB in total. |
| T3 | Build city search on the front end (attached light dropdown, typo tolerance; no outside place search, see SPEC §3.1). | All 50 searches in SPEC §9.1 pass, using an automated test page. |
| T4 | Write a source loader that imports `sources.csv` into D1. | Row count = 105, and only active/retry rows are selected. |
| T5 | Build the collector: fetch with the honest User-Agent, parse RSS/Atom/RDF, per-story filter, date clamp, de-duplication, topic tagging and city matching. Store the results and write `source_health`. | One run stores stories; no stored story has a description under 8 words; the health table is filled. |
| T6 | Add source health auto-disable, the `/status` page, and the hourly schedule (GitHub Actions, per T0). | A forced-fail source is disabled after 6 runs. |
| T7 | Build the edition builder: sections, ranking, coverage tiers, nearest-city fallback, busy-hour step-down, Short (first sentence) and Medium (full description + "Also reported by") text built without AI, and the D1 `editions` table + edge cache. Add the `/api/edition` endpoint. | SPEC §9 tests 2, 3, 4 and 10 pass. |
| T8 | Build front-end rendering to match `mockup.html`: chips with a separate Select all, the length control, localStorage, Reset, loading/empty/error states, and print CSS. | Tests 7 and 8 pass, and the page visually matches the mockup. |
| T9 | Add weather (Open-Meteo) and the thought of the day (366-quote JSON). | Both show for Mumbai, and weather hides gracefully when offline. |
| T10 | Add AI writing for **Detailed only** in the collector: Workers AI with Groq backup, a facts-only prompt, the `ai_rewrite` check, the fact threshold, budget priority (City → India → World), and a daily budget stop. | Test 5 passes, and 10 sampled stories contain no facts absent from their sources. |
| T11 | **Source gap round:** replace the HT city URLs with the real list from the HT RSS page, find feeds for the `todo` rows, retest India Today from the cloud, and add Gujarat and missing-city local sources. Re-run `source_audit.py`. | Audit report uploaded, and `sources.csv` is updated. |
| T12 | Do the launch check: Lighthouse, a security pass (no keys in the front end, input validation, CORS), an About page listing the sources, and a README. | Test 9 passes, and the checklist is ticked. |
