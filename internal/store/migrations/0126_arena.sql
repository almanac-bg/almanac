-- The Арена (play/arena.go): matches of twenty, played against the server's clock, and the опит they give.
--
-- A player in the Арена: their face (one nobody else has), their опит and when it was reached (equal опит is ordered
-- by who reached it first), the day of their last match (a Bulgarian day's number, days since 1970-01-01) and the
-- days of time away already taken off since, their numbers, what time away has cost since the last match (away: JSON
-- [days, lost]) and what leaving a match cost (note), both said on the front page until the next match starts, and
-- the numbers made from their answers (stats: JSON). A player with no match has no place (games = 0).
CREATE TABLE arena_players (
  user_id  INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  face     INTEGER UNIQUE,
  exp      INTEGER NOT NULL DEFAULT 0,
  reached  INTEGER NOT NULL DEFAULT 0,
  last_day INTEGER NOT NULL DEFAULT 0,
  faded    INTEGER NOT NULL DEFAULT 0,
  games    INTEGER NOT NULL DEFAULT 0,
  wins     INTEGER NOT NULL DEFAULT 0,
  finals   INTEGER NOT NULL DEFAULT 0,
  best     INTEGER NOT NULL DEFAULT 0,
  away     TEXT,
  note     TEXT,
  stats    TEXT NOT NULL DEFAULT '{}'
) STRICT;
-- The board: the places are counts of who has more опит, and its lists go in the board's order.
CREATE INDEX arena_players_board ON arena_players (exp DESC, reached, user_id) WHERE games > 0;

-- A player's опит after each match, and after time away took some (place 0): the profile's chart, the latest kept.
CREATE TABLE arena_log (
  id      INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  at      INTEGER NOT NULL,
  exp     INTEGER NOT NULL,
  place   INTEGER NOT NULL,
  d       INTEGER NOT NULL,
  rank    INTEGER
) STRICT;
CREATE INDEX arena_log_user ON arena_log (user_id, at);

-- A match: the twenty seats, the round, the question showing and when it was served, the jokers, the player's turns,
-- whether and how it was counted (state: JSON). Ended once it's over for the player: finished, left, or closed. One
-- left before its first question is deleted, so an id is never given again (AUTOINCREMENT): a call late for a match
-- gone (a leave's beacon) never reaches the player's next one.
CREATE TABLE arena_matches (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id   INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created   INTEGER NOT NULL,
  touched   INTEGER NOT NULL,
  served_at INTEGER,
  ended     INTEGER,
  state     TEXT NOT NULL
) STRICT;
CREATE INDEX arena_matches_user ON arena_matches (user_id, ended);
-- Who is in the Арена now: a question served in the last minutes.
CREATE INDEX arena_matches_served ON arena_matches (served_at) WHERE served_at IS NOT NULL;
-- The matches still open, by their last call: those left open, counted each minute (play.ArenaTidy).
CREATE INDEX arena_matches_open ON arena_matches (touched) WHERE ended IS NULL;

-- The questions a match served the player, and what they answered (pick NULL: none, or watching): what they've seen,
-- which no game deals them again while there are others (play.seenBy).
CREATE TABLE arena_answers (
  match_id    INTEGER NOT NULL REFERENCES arena_matches (id) ON DELETE CASCADE,
  n           INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  pick        INTEGER,
  is_right    INTEGER NOT NULL DEFAULT 0,
  ms          INTEGER,
  at          INTEGER NOT NULL,
  PRIMARY KEY (match_id, n)
) STRICT, WITHOUT ROWID;
CREATE INDEX arena_answers_question ON arena_answers (question_id);
