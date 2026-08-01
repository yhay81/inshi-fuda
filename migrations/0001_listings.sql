PRAGMA foreign_keys = ON;

CREATE TABLE listings (
  id TEXT PRIMARY KEY CHECK(length(id) = 32),
  manager_token_hash TEXT NOT NULL CHECK(length(manager_token_hash) = 64),
  creator_session_id TEXT NOT NULL CHECK(length(creator_session_id) = 36),
  trainer_id TEXT NOT NULL CHECK(length(trainer_id) = 9 AND trainer_id NOT GLOB '*[^0-9]*'),
  purpose TEXT NOT NULL CHECK(purpose IN ('factor', 'support', 'both')),
  event_context TEXT NOT NULL CHECK(event_context IN ('daily', 'champions', 'loh', 'factor-run')),
  distance TEXT NOT NULL CHECK(distance IN ('all', 'sprint', 'mile', 'middle', 'long', 'dirt')),
  strategy TEXT NOT NULL CHECK(strategy IN ('all', 'escape', 'leader', 'betweener', 'chaser')),
  representative TEXT NOT NULL DEFAULT '' CHECK(length(representative) <= 32),
  blue_factor TEXT NOT NULL CHECK(blue_factor IN ('none', 'speed', 'stamina', 'power', 'guts', 'wisdom')),
  blue_stars INTEGER NOT NULL DEFAULT 0 CHECK(blue_stars BETWEEN 0 AND 9),
  red_factor TEXT NOT NULL CHECK(red_factor IN ('none', 'turf', 'dirt', 'sprint', 'mile', 'middle', 'long', 'escape', 'leader', 'betweener', 'chaser')),
  red_stars INTEGER NOT NULL DEFAULT 0 CHECK(red_stars BETWEEN 0 AND 9),
  unique_factor TEXT NOT NULL DEFAULT '' CHECK(length(unique_factor) <= 32),
  unique_stars INTEGER NOT NULL DEFAULT 0 CHECK(unique_stars BETWEEN 0 AND 9),
  white_factors TEXT NOT NULL DEFAULT '' CHECK(length(white_factors) <= 100),
  support_name TEXT NOT NULL DEFAULT '' CHECK(length(support_name) <= 40),
  support_stage INTEGER NOT NULL DEFAULT 0 CHECK(support_stage BETWEEN 0 AND 4),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 80),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'full', 'closed', 'hidden')),
  extensions INTEGER NOT NULL DEFAULT 0 CHECK(extensions BETWEEN 0 AND 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX listings_public_idx ON listings(status, expires_at, updated_at DESC);
CREATE INDEX listings_filter_idx ON listings(purpose, distance, strategy, blue_factor, red_factor, status, expires_at);
CREATE INDEX listings_creator_idx ON listings(creator_session_id, created_at DESC);
CREATE INDEX listings_trainer_idx ON listings(trainer_id, status, expires_at);

CREATE TABLE listing_signals (
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL CHECK(length(session_id) = 36),
  kind TEXT NOT NULL CHECK(kind IN ('followed', 'full')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(listing_id, session_id, kind)
);

CREATE TABLE content_reports (
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL CHECK(length(session_id) = 36),
  reason TEXT NOT NULL CHECK(reason IN ('invalid', 'unsafe', 'spam', 'other')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(listing_id, session_id)
);

CREATE TABLE product_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK(name IN ('visited', 'listing_created', 'trainer_id_copied', 'follow_confirmed', 'board_filtered', 'listing_managed', 'returned')),
  session_id TEXT NOT NULL CHECK(length(session_id) = 36),
  listing_id TEXT NOT NULL DEFAULT '' CHECK(length(listing_id) IN (0, 32)),
  day TEXT NOT NULL CHECK(length(day) = 10),
  created_at INTEGER NOT NULL,
  is_qa INTEGER NOT NULL DEFAULT 0 CHECK(is_qa IN (0, 1)),
  UNIQUE(name, session_id, listing_id, day)
);

CREATE INDEX product_events_day_idx ON product_events(day, name, is_qa);
