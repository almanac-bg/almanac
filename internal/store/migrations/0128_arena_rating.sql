-- rebuild: the Арена's опит becomes a rating (play/arena_exp.go, the owner, 8 Dec 2026). A match is nineteen meetings,
-- one with each other seat, and moves опит by how they went against how they were expected to go; it no longer falls
-- with time away. Everyone starts again at 1500: the опит shown (exp, whole, for the boards) and the rating it is
-- shown from (rating, as counted, never rounded, so that small moves add up honestly). The line starts again with it,
-- and so does a note of what leaving cost: both were in the old опит. SQLite drops a column's default only by
-- rebuilding the table; every column kept is copied, and the indexes are made again as they are now.
-- drops: arena_players.faded, arena_players.away
CREATE TABLE arena_players_new (
  user_id  INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  face     INTEGER UNIQUE,
  exp      INTEGER NOT NULL DEFAULT 1500,
  rating   REAL NOT NULL DEFAULT 1500,
  reached  INTEGER NOT NULL DEFAULT 0,
  last_day INTEGER NOT NULL DEFAULT 0,
  games    INTEGER NOT NULL DEFAULT 0,
  wins     INTEGER NOT NULL DEFAULT 0,
  finals   INTEGER NOT NULL DEFAULT 0,
  best     INTEGER NOT NULL DEFAULT 0,
  note     TEXT,
  stats    TEXT NOT NULL DEFAULT '{}',
  looked   INTEGER NOT NULL DEFAULT 0
) STRICT;
INSERT INTO arena_players_new (user_id, face, exp, rating, reached, last_day, games, wins, finals, best, note, stats,
    looked)
  SELECT user_id, face, 1500, 1500, reached, last_day, games, wins, finals, best, NULL, stats, looked
  FROM arena_players;
DROP TABLE arena_players;
ALTER TABLE arena_players_new RENAME TO arena_players;
CREATE INDEX arena_players_board ON arena_players (exp DESC, reached, user_id) WHERE games > 0;
CREATE INDEX arena_players_looked ON arena_players (looked);

DELETE FROM arena_log;

-- A match open as the rating comes, and its room, were dealt in the old опит (its seats' and its people's): the match
-- is ended where it is, uncounted, and the rooms go, so that nothing is counted, nor joined, on the old scale.
UPDATE arena_matches SET ended = touched WHERE ended IS NULL;
UPDATE arena_matches SET room_id = NULL WHERE room_id IS NOT NULL;
DELETE FROM arena_rooms;
