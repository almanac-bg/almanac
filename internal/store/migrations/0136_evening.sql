-- Вечерта (play/evening.go): the day's live hall at 21:00, one a day, played against the server's clock and settled
-- call by call. Nothing of it lives in the server's memory alone: a restart mid-game loses nothing.
--
-- An evening: its day (Bulgaria's), the moment it starts (21:00 that day: a test moves it), and once it has started,
-- how many sat down by then (seats), the questions it deals (deck: JSON, each with its words and options as served),
-- how many of its steps (a question each) are settled, the step its final began at, how many steps it took once
-- it ended (0: too few to play), and whether it was called off (off: no questions to deal, or the server away for
-- more than a step mid-game: it ends there, with no game, and the page says so).
CREATE TABLE evenings (
  day     TEXT PRIMARY KEY,
  starts  INTEGER NOT NULL,
  seats   INTEGER,
  deck    TEXT,
  settled INTEGER NOT NULL DEFAULT 0,
  final   INTEGER,
  ended   INTEGER,
  off     INTEGER NOT NULL DEFAULT 0
) STRICT, WITHOUT ROWID;

-- Who is in the hall: a seat taken by 21:00, or (late) watching, come after. A seat goes out at a round (out: its
-- number) with its place; the winner keeps no out, and its place is 1.
CREATE TABLE evening_seats (
  id      INTEGER PRIMARY KEY,
  day     TEXT NOT NULL REFERENCES evenings (day) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  sat     INTEGER NOT NULL,
  late    INTEGER NOT NULL DEFAULT 0,
  out     INTEGER,
  place   INTEGER,
  UNIQUE (day, user_id)
) STRICT;
CREATE INDEX evening_seats_user ON evening_seats (user_id);

-- The questions the evening served each person in the hall (n: its step), and what they answered (pick NULL: none, or
-- watching), in ms from the question's start, clamped: met, as a question played anywhere is (play.seenBy,
-- metBeforeSQL).
CREATE TABLE evening_answers (
  seat_id     INTEGER NOT NULL REFERENCES evening_seats (id) ON DELETE CASCADE,
  n           INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  pick        INTEGER,
  is_right    INTEGER NOT NULL DEFAULT 0,
  ms          INTEGER,
  at          INTEGER NOT NULL,
  PRIMARY KEY (seat_id, n)
) STRICT, WITHOUT ROWID;
CREATE INDEX evening_answers_question ON evening_answers (question_id);
