-- The GoodTimes D1 schema (DESIGN.md data model + T0 editions table)
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,              -- feed_url, or "todo:<publisher>|<coverage>" when there is no feed yet
  country TEXT NOT NULL,
  level TEXT NOT NULL,
  coverage TEXT,
  publisher TEXT NOT NULL,
  feed_url TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('primary','rank_only')),
  status TEXT NOT NULL CHECK (status IN ('active','retry','todo','disabled')),
  ai_rewrite TEXT NOT NULL CHECK (ai_rewrite IN ('yes','no','check')),
  photo TEXT,
  notes TEXT,
  in_csv INTEGER NOT NULL DEFAULT 1,
  health_disabled_at TEXT,               -- set by source health auto-disable (T6); survives CSV reloads
  CHECK (feed_url IS NOT NULL OR status = 'todo')
);
CREATE INDEX IF NOT EXISTS idx_sources_status ON sources(status);

CREATE TABLE IF NOT EXISTS source_health (
  source_id INTEGER NOT NULL REFERENCES sources(id),
  run_at TEXT NOT NULL,
  http INTEGER,
  items INTEGER,
  described INTEGER,
  newest_hours REAL,
  error TEXT,
  retry_after TEXT,                      -- set when a feed answers 429 with Retry-After; skipped until then
  PRIMARY KEY (source_id, run_at)
);

CREATE TABLE IF NOT EXISTS stories (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  short_text TEXT NOT NULL,
  medium_text TEXT NOT NULL,
  detailed_json TEXT,
  image_url TEXT,
  image_credit TEXT,
  topic TEXT NOT NULL,
  level TEXT NOT NULL,
  city_id TEXT,
  published_at TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  rank REAL
);
CREATE INDEX IF NOT EXISTS idx_stories_published ON stories(published_at);
CREATE INDEX IF NOT EXISTS idx_stories_city ON stories(city_id, published_at);

CREATE TABLE IF NOT EXISTS story_sources (
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES sources(id),
  url TEXT NOT NULL,
  description TEXT,
  PRIMARY KEY (story_id, source_id)
);

CREATE TABLE IF NOT EXISTS editions (
  city_id TEXT PRIMARY KEY,
  built_at TEXT NOT NULL,
  json TEXT NOT NULL
);
