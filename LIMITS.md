# The GoodTimes — Free-tier limits (T0)
*Checked 27 Dec 2026 from the official pages linked below. Free plans only, so the services stop rather than bill when a limit is reached. Recheck before launch (T12).*

## 1. Limits

### Cloudflare Workers (Free) — [limits](https://developers.cloudflare.com/workers/platform/limits/), [cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
| Item | Free limit |
|---|---|
| Requests | 100,000 / day (resets 00:00 UTC; error 1027 after) |
| CPU time per HTTP request | **10 ms** |
| CPU time per Cron Trigger run | **10 ms** |
| Wall-clock per Cron run | 15 min (network waits don't count as CPU) |
| Subrequests per invocation | 50 (1,000 to Cloudflare services) |
| Open connections waiting at once | 6 |
| Cron Triggers per account | 5 |
| Memory | 128 MB · Worker size 64 MiB · startup 1 s |
| Note from Cloudflare | "Heavier workloads that … parse large payloads typically use 10–20 ms." |

### Cloudflare D1 (Free) — [limits](https://developers.cloudflare.com/d1/platform/limits/), [pricing](https://developers.cloudflare.com/d1/platform/pricing/)
| Item | Free limit |
|---|---|
| Rows read | 5,000,000 / day |
| Rows written | 100,000 / day (index updates add written rows) |
| Storage | 500 MB per database, 5 GB total, 10 databases |
| Queries per Worker invocation | 1,000 (a `batch()` counts as 1) |
| Statement size / bound params | 100 KB / 100 |
| Row size | 2 MB |

### Cloudflare KV (Free) — [limits](https://developers.cloudflare.com/kv/platform/limits/), [pricing](https://developers.cloudflare.com/kv/platform/pricing/)
| Item | Free limit |
|---|---|
| Reads | 100,000 / day |
| Writes | **1,000 / day**, counted per key (bulk writes count every key) |
| Deletes / lists | 1,000 / day each |
| Same-key writes | 1 per second |
| Storage | 1 GB · value up to 25 MiB |

### Cloudflare Pages (Free) — [limits](https://developers.cloudflare.com/pages/platform/limits/)
| Item | Free limit |
|---|---|
| Builds | 500 / month, 1 at a time, 20 min each |
| Files per site | 20,000 · 25 MiB per file |
| Pages Functions | count against the Workers request and CPU limits above |

### Cloudflare Workers AI (Free) — [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [limits](https://developers.cloudflare.com/workers-ai/platform/limits/)
| Item | Free limit |
|---|---|
| Daily allowance | **10,000 Neurons / day** (resets 00:00 UTC; calls fail after, so no bill on Free) |
| Text generation rate | 300 requests / min |
| `@cf/meta/llama-3.1-8b-instruct-fp8-fast` | 4,119 Neurons per M input tokens · 34,868 per M output tokens |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | 26,668 per M input · 204,805 per M output |
| Some models (Kimi, GLM, DeepSeek v4, …) | need a paid plan, **never use** |

### Cloudflare Queues (Free) — [pricing](https://developers.cloudflare.com/queues/platform/pricing/)
10,000 operations / day (about 3 per message). Considered for Worker batching only.

### Cloudflare REST API — [limits](https://developers.cloudflare.com/fundamentals/api/reference/limits/)
1,200 requests / 5 min per user (all calls blocked for 5 min if exceeded).

### Groq (Free plan) — [rate limits](https://console.groq.com/docs/rate-limits)
| Model (text) | RPM | RPD | TPM | TPD |
|---|---|---|---|---|
| openai/gpt-oss-20b, openai/gpt-oss-120b, qwen/qwen3.8-27b | 10 | **100** | 8,000 | 200,000 |
Returns HTTP 429 when exceeded. The exact limits for your account are shown on the console Limits page after sign-up (recheck at T10).

### GitHub Actions — [billing](https://docs.github.com/en/actions/concepts/billing-and-usage), [schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- Free for standard GitHub-hosted runners in **public** repositories.
- Schedules run at most every 5 min (UTC). They can be **delayed at the start of each hour, and queued jobs may be dropped** under heavy load.
- In a public repo, scheduled workflows are **disabled after 60 days with no repository activity**.

### Open-Meteo (free, non-commercial) — [terms](https://open-meteo.com/en/terms)
- Under 10,000 calls / day, 5,000 / hour, 600 / min, counted per IP or app. Browser calls are counted per reader.
- Non-commercial only: no ads or subscriptions. The GoodTimes qualifies.
- Data is CC-BY 4.0, so the weather box needs the credit "Weather data by Open-Meteo.com".

### Photon (komoot) — [terms](https://photon.komoot.io/)
- "Please be fair — extensive usage will be throttled". There's no uptime guarantee.
- Data comes from OpenStreetMap, so show "© OpenStreetMap contributors" with the results.
- We call it only when the reader clicks "Search all places", as SPEC §3.1 requires.
- **Update 27 Dec 2026 (T3):** Photon returns **403 Forbidden** to every request from a `*.pages.dev` site (checked with the `Referer` header: pages.dev → 403; github.io, workers.dev, custom domains → 200). We do not work around the block. Owner decision: drop "Search all places"; the built-in GeoNames list (43,956 places) is the only place search. Nominatim was considered: allowed for click-only use at ≤1 request/s, but not chosen.

## 2. Load estimate (`sources.csv`: 98 active + 1 retry = 99 feeds per hour)
| Resource | Estimate | Free limit | Use |
|---|---|---|---|
| Feed fetches | 99 / h = 2,376 / day | 50 subrequests per Worker run | needs ≥ 2–3 runs per hour on Workers |
| Feed parsing CPU | ~2–20 ms per feed (Cloudflare's own figure for parsing large payloads) | 10 ms per run | **does not fit reliably** |
| D1 rows written | ~300 new stories/h × (story + source link + indexes) + 99 health rows + clean-up ≈ 1,900 / h ≈ 46,000 / day | 100,000 / day | ~46 % |
| Workers AI (Detailed only) | ~800 in + ~500 out tokens ≈ 21 Neurons per story (8B model) | 10,000 / day | about 470 Detailed stories / day |
| Groq backup | 1 request per story | 100 / day | about 100 Detailed stories / day |
| AI-eligible stories | only 21 of 105 sources allow AI, and every merged source must allow it | — | well under the budget |
| Edition API | 1 Worker request per page view | 100,000 / day | fine for a personal site |
| D1 editions | 38 local editions (20 strong + 18 thin) × 24 h = 912 writes / day | KV: 1,000 / day → moved to D1 (100,000 / day) | ~1 % of D1 (see §4) |

## 3. Decision: collector host = **GitHub Actions** (the SPEC §8 fallback)
Why the Worker-in-batches plan is too tight:
- Every Worker run, Cron included, gets only **10 ms CPU**. One large RSS/Atom feed can take that much to parse, by Cloudflare's own figure.
- Splitting the job into one feed per run would need about 100 chained runs every hour, using Queues at ~7,100 of 10,000 operations a day.
- Any feed that keeps going over 10 ms would fail every run, and the health rules would then wrongly auto-disable it.

The plan:
- **Collector:** a public GitHub repo with a workflow scheduled hourly at **minute 17**, which avoids the top-of-hour delays. Collection logic (fetch with `GoodTimesBot/1.0`, parse, filter, de-duplicate, tag, match cities) is the same as in SPEC.
- **Writing results:** D1 through the Cloudflare REST API, with many statements per call (a few dozen calls per run, far below 1,200 / 5 min).
- **AI (Detailed only, T10):** Workers AI REST API first (same 10,000 Neurons/day), then Groq. Daily budget stop proposed at **9,000 Neurons** and **90 Groq requests**, to confirm at T10.
- **Secrets:** the Cloudflare API token and Groq key are stored only as GitHub Actions secrets, never in the front end or the repo.
- **60-day auto-disable:** the workflow commits a small weekly health snapshot so the repo stays active. `/status` shows the time of the last run, so a stopped collector is visible.
- **Cloudflare Worker:** keeps only `/api/edition`, `/api/places` and `/status`, each a light read within 10 ms. It uses no Cron Triggers.
- **Dropped runs:** the edition simply stays one hour older. Nothing breaks.

## 4. Decision: editions stored in D1, not KV (owner approved, 27 Dec 2026)
Rebuilding 38 editions every hour in KV would use 912 of the 1,000 free writes a day. Instead:
- The collector builds the editions each hour and writes them to a D1 `editions` table, one row per city. That is about 912 of 100,000 free D1 writes a day (~1 %).
- The API Worker reads one row per request and keeps it in Cloudflare's free edge cache (Cache API) for 1 h.
- KV is not used.
