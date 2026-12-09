-- rebuild: every player has a face, the Арена's, no two the same (the owner, 9 Dec 2026, the whole site's redesign):
-- users.face, the number of the face web/src/art/face.ts draws, in place of the animal (users.avatar) and of the face
-- the Арена kept for its own players (arena_players.face, which moves here). A face a player has in the Арена stays
-- theirs; everyone else gets the lowest one nobody has, the oldest players first (the first faces are the most unlike
-- one another). 62400 is play.FaceCount: past it a player has none, and shows the face of their id's remainder.
-- arena_players is rebuilt without its face (a UNIQUE column can't be dropped): every other column copied, its
-- indexes made again as they are.
-- drops: users.avatar, arena_players.face
ALTER TABLE users ADD COLUMN face INTEGER;

UPDATE users SET face = a.face FROM arena_players a WHERE a.user_id = users.id AND a.face IS NOT NULL;

WITH RECURSIVE
  n (i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < 62400),
  free AS (SELECT i, row_number() OVER (ORDER BY i) AS k FROM n
    WHERE i NOT IN (SELECT face FROM users WHERE face IS NOT NULL)),
  need AS (SELECT id, row_number() OVER (ORDER BY id) AS k FROM users WHERE face IS NULL)
UPDATE users SET face = f.i FROM (SELECT need.id, free.i FROM need JOIN free USING (k)) f WHERE users.id = f.id;

CREATE UNIQUE INDEX users_face ON users (face);

ALTER TABLE users DROP COLUMN avatar;

CREATE TABLE arena_players_new (
  user_id  INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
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
INSERT INTO arena_players_new (user_id, exp, rating, reached, last_day, games, wins, finals, best, note, stats, looked)
  SELECT user_id, exp, rating, reached, last_day, games, wins, finals, best, note, stats, looked FROM arena_players;
DROP TABLE arena_players;
ALTER TABLE arena_players_new RENAME TO arena_players;
CREATE INDEX arena_players_board ON arena_players (exp DESC, reached, user_id) WHERE games > 0;
CREATE INDEX arena_players_looked ON arena_players (looked);
