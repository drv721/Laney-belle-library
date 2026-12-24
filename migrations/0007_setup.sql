-- First-time setup: photos of each bookcase and each row, row names, what the
-- shelf photos showed, and where each person is in the setup walkthrough.
-- Only adds: nothing is renamed or removed.

-- A photo of the whole bookcase (the app's own address for it, with a version).
ALTER TABLE locations ADD COLUMN photo_url TEXT;

-- One row (or cubby or shelf) of a bookcase: her name for it, its photo, and
-- the books read off that photo, left to right, with what each matched.
CREATE TABLE shelf_rows (
  location_id TEXT NOT NULL,
  row_no      INTEGER NOT NULL,
  name        TEXT,
  photo_url   TEXT,
  slots_json  TEXT,
  read_at     TEXT,
  updated_at  TEXT NOT NULL,
  updated_by  TEXT,
  PRIMARY KEY (location_id, row_no)
);

-- Small per-person state the app keeps on the server, like how far the setup
-- walkthrough got, so it picks up on any device. One row per person per key.
CREATE TABLE app_state (
  email      TEXT NOT NULL,
  key        TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (email, key)
);
