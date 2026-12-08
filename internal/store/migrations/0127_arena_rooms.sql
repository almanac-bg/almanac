-- The Арена's rooms (play/arena_play.go): the people who press ИГРАЙ near the same time play one match, the server
-- playing the seats nobody took.
--
-- A room is a match: when it opened and when it starts (ms), whether it has, and the match itself (state: JSON: its
-- twenty seats, a person's by their part's id and never by name, the deck, the question showing, the answers). Each
-- person in it has their part of it (arena_matches, room_id: their turns and their count), by which they call it.
CREATE TABLE arena_rooms (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  opened  INTEGER NOT NULL,
  starts  INTEGER NOT NULL,
  started INTEGER NOT NULL DEFAULT 0,
  state   TEXT NOT NULL
) STRICT;
-- By when they start: the one gathering a person joining takes a seat in, and those an hour old, dropped once
-- their match has ended for everyone (each part keeps its room_id until then).
CREATE INDEX arena_rooms_starts ON arena_rooms (starts);

ALTER TABLE arena_matches ADD COLUMN room_id INTEGER REFERENCES arena_rooms (id);
CREATE INDEX arena_matches_room ON arena_matches (room_id);

-- When the player last opened the Арена's front page (ms): someone about, whom a room just opened waits for.
ALTER TABLE arena_players ADD COLUMN looked INTEGER NOT NULL DEFAULT 0;
CREATE INDEX arena_players_looked ON arena_players (looked);

-- A match still open from before rooms is ended where it is, uncounted: its state can't be played on.
UPDATE arena_matches SET ended = touched WHERE ended IS NULL;
