# STATUS — The GoodTimes
- **Milestone:** T1 done. Live: https://goodtimes-9sm.pages.dev (masthead, self-hosted fonts, colours). Version: none yet.
- **Done:** T0 LIMITS.md; T1 scaffold (web/, worker/ stub, db/schema.sql applied to live D1 `goodtimes`, Pages project `goodtimes`).
- **Next 3 actions:** 1) first push to MadRac16/goodtimes (owner signs in) 2) T2 place-index build script 3) deploy the API Worker when it has real endpoints (T7).
- **Deploy:** `npm run deploy:web` (Pages); `npm test` (set SITE_URL for the live check). Cloudflare login is via `wrangler login --browser=false`, opened in Opera.
- **Key decisions:** collector = GitHub Actions hourly at :17 (Workers Free = 10 ms CPU); editions in D1 `editions` table + edge cache (no KV); AI stop at 9,000 Neurons / 90 Groq calls per day (confirm at T10).
- **Identity:** all commits and the GitHub account use MadRac16 (359146912+MadRac16@users.noreply.github.com), set for this repo only.
- **Open issues:** none.
- **Techniques adopted:** git checkpoints; secrets only in GitHub Actions secrets.
- **Tests:** 7/7 pass (6 local + live site). **Last security review:** none yet.
