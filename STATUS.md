# STATUS — The GoodTimes
- **Milestone:** T0 done (free-tier limits verified). Version: none yet (pre-T1).
- **Done:** LIMITS.md with 16 official sources; SPEC §8, DESIGN data model and TASKS T6/T7 updated for the decisions below.
- **Next 3 actions:** 1) T1 scaffold (Pages + Worker + D1 schema + fonts) 2) owner creates free Cloudflare account + installs Node.js 3) owner creates the public GitHub repo under MadRac16.
- **Key decisions:** collector = GitHub Actions hourly at :17 (Workers Free = 10 ms CPU); editions in D1 `editions` table + edge cache (no KV); AI stop at 9,000 Neurons / 90 Groq calls per day (confirm at T10).
- **Identity:** all commits and the GitHub account use MadRac16 (359146912+MadRac16@users.noreply.github.com), set for this repo only.
- **Open issues:** none.
- **Techniques adopted:** git checkpoints; secrets only in GitHub Actions secrets.
- **Tests:** none yet (no code). **Last security review:** none yet.
