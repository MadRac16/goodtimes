"""GoodTimes source audit v3.  Usage:  python source_audit.py sources.csv
Reads active/retry rows, writes audit_YYYY-MM-DD.csv. Standard library only.
Identifies itself honestly; does not bypass blocks."""
import csv, sys, re, ssl, datetime as dt, urllib.request, urllib.robotparser
from email.utils import parsedate_to_datetime
import xml.etree.ElementTree as ET
UA = "GoodTimesBot/1.0 (personal news reader; audit)"
AI_BOTS = ["GPTBot","ClaudeBot","anthropic-ai","CCBot","Google-Extended","PerplexityBot","Bytespider","Applebot-Extended","meta-externalagent"]
try:
    import certifi; CTX = ssl.create_default_context(cafile=certifi.where())
except Exception:
    CTX = ssl.create_default_context()
def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/rss+xml, application/xml, text/xml, */*"})
    with urllib.request.urlopen(req, timeout=20, context=CTX) as r:
        return r.status, r.read()
def text(s):
    s = re.sub(r"<[^>]+>", " ", s or ""); s = re.sub(r"&[a-z#0-9]+;", " ", s)
    return re.sub(r"\s+", " ", s).strip()
def local(tag): return tag.rsplit("}",1)[-1].lower()
def parse_date(s):
    if not s: return None
    try: d = parsedate_to_datetime(s)
    except Exception:
        try: d = dt.datetime.fromisoformat(s.strip().replace("Z","+00:00"))
        except Exception: return None
    return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)
def audit(url):
    code, body = get(url)
    root = ET.fromstring(body)
    items = [e for e in root.iter() if local(e.tag) in ("item","entry")]
    now = dt.datetime.now(dt.timezone.utc); described = words = photos = future = 0; newest = None
    for it in items:
        f = {}
        for c in it:
            n = local(c.tag)
            if n in ("description","summary","encoded","content") and len(text(c.text)) > len(f.get("d","")): f["d"] = text(c.text)
            if n == "title": f["t"] = text(c.text)
            if n in ("pubdate","published","updated","date") and "p" not in f: f["p"] = c.text
            if n in ("content","thumbnail","enclosure") and (c.get("url") or "").strip(): f["img"] = 1
        raw = ET.tostring(it, encoding="unicode")
        if "img" not in f and re.search(r"<img|&lt;img", raw): f["img"] = 1
        d = f.get("d",""); wc = len(d.split())
        if wc >= 8 and d.lower() != f.get("t","").lower(): described += 1; words += wc
        photos += "img" in f
        p = parse_date(f.get("p"))
        if p:
            if p > now + dt.timedelta(minutes=10): future += 1
            else:
                h = (now - p).total_seconds()/3600; newest = h if newest is None else min(newest, h)
    return code, len(items), described, (round(words/described) if described else ""), photos, ("" if newest is None else round(newest,1)), future
def ai_blocked(url):
    try:
        base = re.match(r"https?://[^/]+", url).group(0); rp = urllib.robotparser.RobotFileParser()
        _, b = get(base + "/robots.txt"); rp.parse(b.decode("utf-8","ignore").splitlines())
        return ";".join(b for b in AI_BOTS if not rp.can_fetch(b, url))
    except Exception: return ""
def verdict(code, n, desc, newest):
    if n == 0: return "EMPTY"
    if newest != "" and newest > 72: return "STALE"
    if desc >= 8: return "GOOD"
    if desc >= 1: return "THIN"
    return "HEADLINES ONLY"
src = sys.argv[1] if len(sys.argv) > 1 else "sources.csv"
rows = [r for r in csv.DictReader(open(src, encoding="utf-8-sig")) if r.get("status") in ("active","retry") and r.get("feed_url")]
out = f"audit_{dt.date.today()}.csv"
with open(out, "w", newline="", encoding="utf-8") as fo:
    w = csv.writer(fo); w.writerow(["level","coverage","publisher","feed_url","role","http","items","described","avg_words","with_photo","newest_hours","future_dates","ai_bots_blocked","verdict"])
    for i, r in enumerate(rows, 1):
        print(f"[{i}/{len(rows)}] {r['publisher']}", flush=True)
        try:
            code, n, d, aw, ph, nh, fu = audit(r["feed_url"]); v = verdict(code, n, d, nh)
        except Exception as e:
            code, n, d, aw, ph, nh, fu, v = f"FAIL {str(e)[:80]}", 0, 0, "", 0, "", 0, "FAIL"
        w.writerow([r["level"],r["coverage"],r["publisher"],r["feed_url"],r["role"],code,n,d,aw,ph,nh,fu,ai_blocked(r["feed_url"]),v])
print("Wrote", out)
