-- What a day's issue came to for everyone who played it, once the day is over (play/sums.go): how many finished it,
-- how many had each score, and how each of its ten went. A player's statistics set their games beside it, and so can
-- a look back at the whole year: kept as counts, never whose they were, it stays as it was when a player goes.
CREATE TABLE day_sums (
  day       TEXT    PRIMARY KEY,
  players   INTEGER NOT NULL,
  -- [[points, how many finished with them]…], the fewest points first.
  points    TEXT    NOT NULL,
  -- [{id, chapter, type, difficulty, asked, right, answered, ms, void}…], the issue's ten in its order.
  questions TEXT    NOT NULL
) STRICT, WITHOUT ROWID;

-- A day's answers also include players who left early. runs_board only covers finished issues and runs_one_a_day
-- starts with the player, so without this the first sweep would scan the entire history again for each day.
CREATE INDEX runs_day_answers ON runs (day) WHERE kind = 'day' AND NOT shadow AND NOT pencil;
