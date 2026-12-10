-- rebuild: a run of a new kind, 'recall' („Повторение“): the facts a player has in pencil, back a week after they last
-- met them, after the day's ten (play/recall.go). SQLite changes a CHECK only by rebuilding the table (store.go);
-- every column is copied, and the indexes are made again as they are now.
CREATE TABLE runs_new (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL CHECK (kind IN ('day', 'chapter', 'duel', 'recall')),
  day         TEXT,
  chapter     TEXT,
  questions   TEXT    NOT NULL,
  at          INTEGER NOT NULL DEFAULT 0,
  shown_at    INTEGER,
  rights      INTEGER NOT NULL DEFAULT 0,
  closeness   INTEGER NOT NULL DEFAULT 0,
  started_at  INTEGER NOT NULL,
  finished_at INTEGER,
  shadow      INTEGER NOT NULL DEFAULT 0,
  told        INTEGER NOT NULL DEFAULT 0,
  pencil      INTEGER NOT NULL DEFAULT 0
) STRICT;
INSERT INTO runs_new (id, user_id, kind, day, chapter, questions, at, shown_at, rights, closeness, started_at,
    finished_at, shadow, told, pencil)
  SELECT id, user_id, kind, day, chapter, questions, at, shown_at, rights, closeness, started_at, finished_at, shadow,
    told, pencil
  FROM runs;
DROP TABLE runs;
ALTER TABLE runs_new RENAME TO runs;
CREATE UNIQUE INDEX runs_one_a_day ON runs (user_id, day) WHERE kind = 'day';
CREATE UNIQUE INDEX runs_one_recall_a_day ON runs (user_id, day) WHERE kind = 'recall';
CREATE INDEX runs_board ON runs (day, rights DESC, closeness DESC) WHERE kind = 'day' AND finished_at IS NOT NULL;
CREATE INDEX runs_user ON runs (user_id, started_at, at, finished_at, told);
CREATE INDEX runs_showing ON runs (shown_at) WHERE kind = 'day' AND finished_at IS NULL AND shown_at IS NOT NULL;
